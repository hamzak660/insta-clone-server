// server/routes/users.js
const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const auth = require('../middleware/auth');

const router = express.Router();
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);

/*
GET USER PROFILE
*/
router.get('/:username', auth, async (req, res) => {
  try {
    const { username } = req.params;
    
    const { data: user, error } = await supabase
      .from('users')
      .select(`
        *,
        follows (
          count()
        ) as followers_count,
        follows:follows_2 (
          count()
        ) as following_count
      `)
      .eq('username', username)
      .single();

    if (error || !user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      ...user,
      followers_count: user.followers_count?.length || 0,
      following_count: user.following_count?.length || 0
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/*
UPDATE PROFILE
*/
router.put('/profile', auth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const { full_name, bio } = req.body;

    const { data, error } = await supabase
      .from('users')
      .update({ full_name, bio, updated_at: new Date().toISOString() })
      .eq('id', userId)
      .select()
      .single();

    if (error) throw error;
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
