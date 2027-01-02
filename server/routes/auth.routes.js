import express from 'express';
import passport from 'passport';
import jwt from 'jsonwebtoken';
import { protect } from '../middleware/auth.middleware.js';

const router = express.Router();

router.get('/github', passport.authenticate('github', { scope: ['user:email', 'repo'] }));

router.get(
  '/github/callback',
  passport.authenticate('github', { failureRedirect: '/?auth=failed', session: false }),
  (req, res) => {
    const token = jwt.sign(
      { id: req.user._id },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' },
    );

    // A URL fragment is not sent to the server in HTTP requests or access logs.
    res.redirect(`${process.env.CLIENT_URL}/auth/callback#token=${encodeURIComponent(token)}`);
  },
);

router.get('/me', protect, (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      id: req.user._id,
      username: req.user.username,
      displayName: req.user.displayName,
      avatarUrl: req.user.avatarUrl,
      email: req.user.email,
      lastSyncedAt: req.user.lastSyncedAt,
      syncStatus: req.user.syncStatus,
    },
  });
});

router.post('/logout', protect, (req, res) => {
  res.status(200).json({ success: true, message: 'Logged out successfully.' });
});

export default router;
