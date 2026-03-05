const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const auth = require('../middleware/auth');
const router = express.Router();

const supabase = createClient(
  process.env.SUPABASE_URL, 
  process.env.SUPABASE_SERVICE_ROLE_KEY  // ✅ Service role bypasses RLS
);

/* HOME FEED - PERFECT LIKES */
router.get('/', auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    
    const { data: posts, error } = await supabase
      .from('posts')
      .select(`
        id,
        caption,
        media_urls,
        created_at,
        likes_count,
        users (
          id,
          username,
          avatar_url
        ),
        post_likes (
          id,
          user_id
        )
      `)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) throw error;

    // ✅ PERFECT likes_count + current user status
    const formattedPosts = posts.map(post => ({
      ...post,
      likes_count: post.likes_count || post.post_likes?.length || 0,
      liked_by_current_user: post.post_likes?.some(like => like.user_id === userId) || false,
      users: post.users  // Keep users data structure
    }));

    res.json(formattedPosts);
  } catch (error) {
    console.error('Posts error:', error);
    res.status(500).json({ error: error.message });
  }
});

/* EXPLORE - ALL POSTS */
router.get('/all', auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    
    const { data: posts } = await supabase
      .from('posts')
      .select(`
        *,
        users (
          id,
          username,
          avatar_url
        ),
        post_likes (
          id,
          user_id
        )
      `)
      .order('created_at', { ascending: false });

    const formattedPosts = posts.map(post => ({
      ...post,
      likes_count: post.likes_count || post.post_likes?.length || 0,
      liked_by_current_user: post.post_likes?.some(like => like.user_id === userId) || false
    }));

    res.json(formattedPosts || []);
  } catch (error) {
    console.error('Posts all error:', error);
    res.status(500).json({ error: error.message });
  }
});

/* TOGGLE LIKE - PERFECT */
router.post('/like/:postId', auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const postId = req.params.postId;
    
    console.log(`🔄 TOGGLE LIKE: user ${userId}, post ${postId}`);
    
    // Check if user already liked this post
    const { data: existing } = await supabase
      .from('post_likes')
      .select('id')
      .eq('user_id', userId)
      .eq('post_id', postId)
      .maybeSingle();
    
    if (existing) {
      // UNLIKE
      const { error: deleteError } = await supabase
        .from('post_likes')
        .delete()
        .eq('user_id', userId)
        .eq('post_id', postId);
      
      if (deleteError) throw deleteError;
      
      console.log('✅ UNLIKED');
      return res.json({ 
        liked: false,
        action: 'unlike',
        likes_count: Math.max(0, (await getPostLikesCount(postId)))
      });
    } else {
      // LIKE
      const { data, error: insertError } = await supabase
        .from('post_likes')
        .insert({ 
          user_id: userId, 
          post_id: postId 
        })
        .select()
        .single();
      
      if (insertError) throw insertError;
      
      console.log('✅ LIKED');
      return res.json({ 
        liked: true,
        action: 'like',
        likes_count: await getPostLikesCount(postId)
      });
    }
  } catch (error) {
    console.error('❌ LIKE ERROR:', error);
    res.status(500).json({ error: error.message });
  }
});

// ✅ HELPER FUNCTION
async function getPostLikesCount(postId) {
  const { count, error } = await supabase
    .from('post_likes')
    .select('*', { count: 'exact', head: true })
    .eq('post_id', postId);
  
  if (error) return 0;
  return count || 0;
}

/* CREATE POST - SUPABASE STORAGE */
router.post('/', auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const caption = req.body.caption || '';
    
    let media_urls = [];
    
    // ✅ UPLOAD TO SUPABASE STORAGE (insta-clone bucket)
    if (req.files && req.files.length > 0) {
      for (let file of req.files) {
        const fileExt = file.mimetype.split('/')[1];
        const fileName = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}.${fileExt}`;
        
        // Upload to Supabase Storage
        const { data, error } = await supabase.storage
          .from('insta-clone')
          .upload(`posts/${fileName}`, file.buffer, {
            contentType: file.mimetype,
            upsert: false
          });
        
        if (error) throw error;
        
        // Get public URL
        const { data: { publicUrl } } = supabase.storage
          .from('insta-clone')
          .getPublicUrl(`posts/${fileName}`);
        
        media_urls.push(publicUrl);
      }
    }

    // Insert post with Supabase Storage URLs
    const { data: post, error: postError } = await supabase
      .from('posts')
      .insert({ 
        user_id: userId, 
        caption, 
        media_urls,
        likes_count: 0
      })
      .select('*, users(username, avatar_url)')
      .single();

    if (postError) throw postError;

    console.log('✅ Post created with Storage URLs:', media_urls);
    res.json({ success: true, post });
  } catch (error) {
    console.error('❌ Post creation error:', error);
    res.status(500).json({ error: error.message });
  }
});


/* GET USER POSTS */
router.get('/user/:username', auth, async (req, res) => {
  try {
    const { username } = req.params;
    const userId = req.user.userId;
    
    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('username', username)
      .single();
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const { data: posts } = await supabase
      .from('posts')
      .select(`
        *,
        users(username, avatar_url),
        post_likes(user_id)
      `)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    const formattedPosts = posts.map(post => ({
      ...post,
      likes_count: post.likes_count || post.post_likes?.length || 0,
      liked_by_current_user: post.post_likes?.some(like => like.user_id === userId) || false
    }));

    res.json(formattedPosts || []);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
