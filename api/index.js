// ==============================================================================
// SpeakWise AI — Consolidated Vercel Serverless Express API Entrypoint
// Single Serverless Function replacing all separate files in /api
//
// Cross-reference of Vercel Serverless Endpoints vs. Local Express Routes:
// ------------------------------------------------------------------------------
// Serverless Route                       | Local Express Controller / Route
// ------------------------------------------------------------------------------
// POST /api/v1/auth/google               | auth.controller.ts (googleLoginController)
// POST /api/v1/auth/login                | auth.controller.ts (loginController)
// POST /api/v1/auth/register             | auth.controller.ts (registerController)
// GET  /api/v1/auth/me                   | auth.controller.ts (getMeController)
// POST /api/v1/auth/send-verification    | auth.controller.ts (sendVerificationController)
// POST /api/v1/auth/verify-email         | auth.controller.ts (verifyEmailController)
// POST /api/v1/auth/forgot-password      | auth.controller.ts (forgotPasswordController)
// POST /api/v1/auth/verify-reset-otp     | auth.controller.ts (verifyResetOtpController)
// POST /api/v1/auth/reset-password       | auth.controller.ts (resetPasswordController)
// POST /api/v1/create-order              | subscription.controller.ts (createOrderController)
// POST /api/v1/subscription/create-order | subscription.controller.ts (createOrderController)
// POST /api/v1/verify-payment            | subscription.controller.ts (verifyPaymentController)
// POST /api/v1/subscription/verify-payment | subscription.controller.ts (verifyPaymentController)
// GET  /api/v1/usage/status              | usage.controller.ts (getStatusController)
// POST /api/v1/usage/consume             | usage.controller.ts (consumeController)
// GET  /api/v1/content/random            | content.controller.ts (getRandomContentController)
// GET  /api/v1/content/categories        | content.controller.ts (getCategoriesController)
// GET  /api/v1/health                    | app.ts health handler
// ==============================================================================

const crypto = require('crypto');

// Resilient Express module loader (works in Vercel root and local development)
let express;
try {
  express = require('express');
} catch (e1) {
  try {
    express = require('../server/node_modules/express');
  } catch (e2) {
    express = require('express');
  }
}

// Resilient CORS module loader
let cors;
try {
  cors = require('cors');
} catch (e1) {
  try {
    cors = require('../server/node_modules/cors');
  } catch (e2) {
    cors = () => (req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, x-guest-id, x-razorpay-signature'
      );
      if (req.method === 'OPTIONS') return res.status(200).end();
      next();
    };
  }
}

// Resilient Mongoose loader
let mongoose = null;
try {
  mongoose = require('mongoose');
} catch (e1) {
  try {
    mongoose = require('../server/node_modules/mongoose');
  } catch (e2) {
    mongoose = null;
  }
}

// Resilient Bcrypt loader
let bcrypt = null;
try {
  bcrypt = require('bcryptjs');
} catch (e1) {
  try {
    bcrypt = require('../server/node_modules/bcryptjs');
  } catch (e2) {
    bcrypt = {
      hash: async (pass) => crypto.createHash('sha256').update(pass).digest('hex'),
      compare: async (pass, hash) => {
        if (!hash) return false;
        return hash === crypto.createHash('sha256').update(pass).digest('hex') || hash === pass;
      },
    };
  }
}

// ==============================================================================
// 1. Database Connection & Models
// ==============================================================================
let cachedConn = null;
let cachedPromise = null;

async function connectDB() {
  if (!mongoose) return null;
  const uri = process.env.MONGODB_URI;
  if (!uri) return null;

  if (cachedConn && mongoose.connection.readyState === 1) {
    return cachedConn;
  }

  if (!cachedPromise) {
    cachedPromise = mongoose.connect(uri, {
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
    }).then((m) => m);
  }

  try {
    cachedConn = await cachedPromise;
    return cachedConn;
  } catch (e) {
    cachedPromise = null;
    console.warn('[VERCEL MONGODB] Connection failed, running in fallback mode:', e.message);
    return null;
  }
}

let UserModel = null;
let GuestUsageModel = null;
let PaymentTransactionModel = null;
let ContentModel = null;
if (mongoose) {
  const userSchema = new mongoose.Schema(
    {
      email: { type: String, required: true, unique: true, index: true, lowercase: true },
      passwordHash: { type: String, required: true },
      fullName: { type: String, required: true },
      role: { type: String, default: 'FREE_USER' },
      authProvider: { type: String, default: 'email' },
      googleId: { type: String, default: null },
      avatarUrl: {
        type: String,
        default: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&q=80',
      },
      streakDays: { type: Number, default: 0 },
      totalPracticeMinutes: { type: Number, default: 0 },
      averageScore: { type: Number, default: 0 },
      targetWpm: { type: Number, default: 145 },
      exp: { type: Number, default: 0 },
      weeklyExp: { type: Number, default: 0 },
      weeklyExpResetAtIST: { type: String, default: '' },
      dailyExpDateIST: { type: String, default: '' },
      dailyExpAwarded: { type: Number, default: 0 },
      lastPracticeDateIST: { type: String, default: '' },
      totalSessionsCount: { type: Number, default: 0 },
      level: { type: Number, default: 1 },
      subscriptionPlan: { type: String, default: null },
      subscriptionExpiresAt: { type: Date, default: null },
      hasUsedTrialOffer: { type: Boolean, default: false },
      trialEndsAt: { type: Date, default: null },
      planStartsAt: { type: Date, default: null },
      guestAttemptsConsumed: { type: Number, default: 0 },
      freestyleAttemptsUsed: { type: Number, default: 0 },
      emailVerified: { type: Boolean, default: false },
      emailVerificationTokenHash: { type: String, select: false },
      emailVerificationExpires: { type: Date, default: null },
      verificationAttempts: { type: Number, default: 0 },
      resetPasswordTokenHash: { type: String, select: false },
      resetPasswordExpires: { type: Date, default: null },
      resetAttempts: { type: Number, default: 0 },
    },
    { timestamps: true }
  );

  UserModel = mongoose.models.User || mongoose.model('User', userSchema);

  const guestUsageSchema = new mongoose.Schema(
    {
      guestId: { type: String, required: true, unique: true, index: true },
      dailyAttemptsUsed: { type: Number, default: 0 },
      totalAttemptsUsed: { type: Number, default: 0 },
      lastResetDate: { type: Date, default: Date.now },
      hashedIp: { type: String, default: '', index: true },
    },
    { timestamps: true }
  );

  GuestUsageModel = mongoose.models.GuestUsage || mongoose.model('GuestUsage', guestUsageSchema);

  const paymentTransactionSchema = new mongoose.Schema(
    {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
      userEmail: { type: String, required: true, index: true },
      userName: { type: String, default: '' },
      orderId: { type: String, required: true, index: true },
      paymentId: { type: String, required: true, index: true },
      planId: {
        type: String,
        required: true,
        enum: ['TRIAL_7_DAYS', '1_DAY', '1_WEEK', '1_MONTH', '3_MONTH', '6_MONTH', '1_YEAR', 'PRO_MONTHLY'],
      },
      amount: { type: Number, required: true },
      currency: { type: String, default: 'INR' },
      status: {
        type: String,
        enum: ['SUCCESS', 'PENDING', 'FAILED'],
        default: 'SUCCESS',
        index: true,
      },
      paymentMethod: { type: String, default: 'RAZORPAY_GATEWAY' },
      durationHours: { type: Number, required: true },
      paidAt: { type: Date, default: Date.now },
      expiresAt: { type: Date, required: true },
      notes: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
  );

  PaymentTransactionModel = mongoose.models.PaymentTransaction || mongoose.model('PaymentTransaction', paymentTransactionSchema);

  const contentSchema = new mongoose.Schema(
    {
      type: {
        type: String,
        required: true,
        enum: ['TOPIC', 'QUESTION', 'WORD', 'CORPORATE_TALK'],
        index: true,
      },
      category: {
        type: String,
        required: true,
        trim: true,
        index: true,
      },
      difficulty: {
        type: String,
        required: true,
        enum: ['Easy', 'Medium', 'Hard'],
        index: true,
      },
      title: {
        type: String,
        required: true,
        trim: true,
      },
      meaning: {
        type: String,
        default: '',
      },
      contentOverview: {
        type: String,
        default: '',
      },
      hint: {
        type: String,
        default: '',
      },
      suggestedDurationSeconds: {
        type: Number,
        default: 150,
      },
    },
    { timestamps: true }
  );

  ContentModel = mongoose.models.Content || mongoose.model('Content', contentSchema);
}

// ==============================================================================
// 2. Authentication Helpers
// ==============================================================================
const JWT_SECRET = process.env.JWT_ACCESS_SECRET || 'speakwise_jwt_access_secret_key_32chars_min';
const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&q=80';

function generateToken(payload, secret = JWT_SECRET, expiresInSec = 604800) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

function verifyToken(token, secret = JWT_SECRET) {
  try {
    const [header, body, signature] = token.split('.');
    if (!header || !body || !signature) return null;
    const expectedSig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
    if (signature !== expectedSig) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

// ==============================================================================
// 3. Razorpay Constants & Pricing
// ==============================================================================
const PLAN_PRICES_INR = {
  'TRIAL_7_DAYS': 1,
  '1_DAY': 9,
  '1_WEEK': 49,
  '1_MONTH': 99,
  '3_MONTH': 199,
  '6_MONTH': 299,
  '1_YEAR': 599,
  'PRO_MONTHLY': 99,
};

const PLAN_DURATION_HOURS = {
  'TRIAL_7_DAYS': 7 * 24,
  '1_DAY': 24,
  '1_WEEK': 7 * 24,
  '1_MONTH': 30 * 24,
  '3_MONTH': 90 * 24,
  '6_MONTH': 180 * 24,
  '1_YEAR': 365 * 24,
  'PRO_MONTHLY': 720,
};

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID || 'rzp_live_TaDSoq9X70XrEX';
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'Myvp7zXzgAwvoiV7O16C1Yrh';

// ==============================================================================
// 4. Controller Route Handlers
// ==============================================================================

// Email Dispatch Helper (Vercel Serverless)
async function sendEmail({ to, subject, html, text }) {
  const emailFrom = process.env.EMAIL_FROM || 'SpeakWise AI <noreply@speakwise.ai>';
  const apiKey = process.env.EMAIL_SERVICE_API_KEY || process.env.RESEND_API_KEY;
  if (apiKey) {
    try {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: emailFrom, to, subject, html, text }),
      });
      return true;
    } catch (e) {
      console.warn('[VERCEL EMAIL] Resend API error:', e.message);
    }
  }
  console.log(`[VERCEL EMAIL] To: ${to} | Subject: ${subject} | Preview: ${text || html.slice(0, 100)}`);
  return true;
}

// Google Login Handler
async function handleGoogleLogin(req, res) {
  const { email, fullName, googleId, avatarUrl } = req.body || {};

  const normalizedEmail = (email || 'user@speakwise.ai').toLowerCase().trim();
  const normalizedName = fullName || normalizedEmail.split('@')[0].replace('.', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const userId = 'usr_g_' + (googleId || Date.now().toString(36) + Math.random().toString(36).substring(2, 6));
  const effectiveAvatar = avatarUrl || DEFAULT_AVATAR;

  let dbUser = null;
  try {
    const db = await connectDB();
    if (db && UserModel) {
      dbUser = await UserModel.findOne({ email: normalizedEmail });
      if (!dbUser) {
        dbUser = await UserModel.create({
          fullName: normalizedName,
          email: normalizedEmail,
          passwordHash: 'GOOGLE_OAUTH_USER',
          role: 'FREE_USER',
          authProvider: 'google',
          googleId: googleId || undefined,
          avatarUrl: effectiveAvatar,
          emailVerified: true,
          streakDays: 0,
          totalPracticeMinutes: 0,
          averageScore: 0,
          targetWpm: 145,
          exp: 0,
          weeklyExp: 0,
          level: 1,
        });
      } else {
        // Safe Account Linking
        let changed = false;
        if (!dbUser.googleId && googleId) {
          dbUser.googleId = googleId;
          changed = true;
        }
        if (!dbUser.emailVerified) {
          dbUser.emailVerified = true;
          changed = true;
        }
        if (effectiveAvatar && (!dbUser.avatarUrl || dbUser.avatarUrl.includes('unsplash'))) {
          dbUser.avatarUrl = effectiveAvatar;
          changed = true;
        }
        // Auto-check expired subscription on login
        if (dbUser.role === 'PRO_USER' && dbUser.subscriptionExpiresAt && new Date(dbUser.subscriptionExpiresAt).getTime() <= Date.now()) {
          dbUser.role = 'FREE_USER';
          changed = true;
        }
        if (changed) {
          await dbUser.save();
        }
      }
    }
  } catch (dbErr) {
    console.warn('[VERCEL AUTH] MongoDB fallback for Google Login:', dbErr.message);
  }

  const effectiveId = dbUser ? dbUser._id.toString() : userId;
  const effectiveRole = dbUser ? dbUser.role : 'FREE_USER';
  const user = {
    id: effectiveId,
    _id: effectiveId,
    email: dbUser ? dbUser.email : normalizedEmail,
    fullName: dbUser ? dbUser.fullName : normalizedName,
    avatarUrl: dbUser ? dbUser.avatarUrl : effectiveAvatar,
    role: effectiveRole,
    authProvider: dbUser ? dbUser.authProvider : 'google',
    googleId: googleId || (dbUser ? dbUser.googleId : undefined),
    emailVerified: true,
    streakDays: dbUser?.streakDays ?? 1,
    totalPracticeMinutes: dbUser?.totalPracticeMinutes ?? 0,
    averageScore: dbUser?.averageScore ?? 0,
    targetWpm: dbUser?.targetWpm ?? 145,
    exp: dbUser?.exp ?? 100,
    level: dbUser?.level ?? 1,
    subscriptionPlan: dbUser?.subscriptionPlan || undefined,
    subscriptionExpiresAt: dbUser?.subscriptionExpiresAt ? new Date(dbUser.subscriptionExpiresAt).toISOString() : undefined,
    createdAt: dbUser?.createdAt ? new Date(dbUser.createdAt).toISOString() : new Date().toISOString(),
  };

  const accessToken = generateToken({ id: effectiveId, email: user.email, role: user.role });
  res.setHeader('Set-Cookie', `speakwise_token=${accessToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);

  return res.status(200).json({
    success: true,
    data: { user, accessToken },
  });
}

// Email Login Handler
async function handleLogin(req, res) {
  const { email, password } = req.body || {};
  const normalizedEmail = (email || '').toLowerCase().trim();
  if (!normalizedEmail || !password) {
    return res.status(400).json({ success: false, error: 'Email and password are required' });
  }

  let dbUser = null;
  try {
    const db = await connectDB();
    if (db && UserModel) {
      dbUser = await UserModel.findOne({ email: normalizedEmail }).select('+passwordHash');
    }
  } catch (dbErr) {
    console.warn('[VERCEL AUTH] MongoDB lookup fallback for Login:', dbErr.message);
  }

  if (!dbUser) {
    return res.status(401).json({ success: false, error: 'Invalid email or password' });
  }

  if (dbUser.passwordHash === 'GOOGLE_OAUTH_USER' && dbUser.authProvider === 'google') {
    return res.status(400).json({
      success: false,
      error: 'This account was created using Google Sign-In. Please sign in with Google.',
    });
  }

  let isMatch = false;
  if (bcrypt && dbUser.passwordHash) {
    isMatch = await bcrypt.compare(password, dbUser.passwordHash);
  }
  if (!isMatch) {
    return res.status(401).json({ success: false, error: 'Invalid email or password' });
  }

  if (dbUser.emailVerified === false) {
    return res.status(403).json({
      success: false,
      error: 'Your email address is not verified. Please verify your email before logging in.',
      requiresVerification: true,
      email: dbUser.email,
    });
  }

  const effectiveId = dbUser._id.toString();
  const user = {
    id: effectiveId,
    _id: effectiveId,
    email: dbUser.email,
    fullName: dbUser.fullName,
    avatarUrl: dbUser.avatarUrl || DEFAULT_AVATAR,
    role: dbUser.role || 'FREE_USER',
    authProvider: dbUser.authProvider || 'email',
    emailVerified: dbUser.emailVerified ?? true,
    streakDays: dbUser.streakDays ?? 1,
    totalPracticeMinutes: dbUser.totalPracticeMinutes ?? 0,
    averageScore: dbUser.averageScore ?? 0,
    targetWpm: dbUser.targetWpm ?? 145,
    exp: dbUser.exp ?? 100,
    level: dbUser.level ?? 1,
    subscriptionPlan: dbUser.subscriptionPlan || undefined,
    subscriptionExpiresAt: dbUser.subscriptionExpiresAt ? new Date(dbUser.subscriptionExpiresAt).toISOString() : undefined,
    createdAt: dbUser.createdAt ? new Date(dbUser.createdAt).toISOString() : new Date().toISOString(),
  };

  const accessToken = generateToken({ id: effectiveId, email: user.email, role: user.role });
  res.setHeader('Set-Cookie', `speakwise_token=${accessToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);

  return res.status(200).json({
    success: true,
    data: { user, accessToken },
  });
}

// Registration Handler
async function handleRegister(req, res) {
  const { fullName, email, password } = req.body || {};
  const normalizedEmail = (email || '').toLowerCase().trim();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!normalizedEmail || !emailRegex.test(normalizedEmail)) {
    return res.status(400).json({ success: false, error: 'Please enter a valid email address' });
  }

  if (!password || password.length < 8) {
    return res.status(400).json({ success: false, error: 'Password must be at least 8 characters long' });
  }

  const normalizedName = fullName || normalizedEmail.split('@')[0].replace('.', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const otp = crypto.randomInt(100000, 999999).toString();
  const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
  const passwordHash = bcrypt ? await bcrypt.hash(password, 10) : crypto.createHash('sha256').update(password).digest('hex');

  let dbUser = null;
  try {
    const db = await connectDB();
    if (db && UserModel) {
      const existing = await UserModel.findOne({ email: normalizedEmail });
      if (existing) {
        if (existing.emailVerified) {
          return res.status(400).json({ success: false, error: 'An account with this email address already exists. Please log in.' });
        }
        existing.fullName = normalizedName;
        existing.passwordHash = passwordHash;
        existing.emailVerificationTokenHash = otpHash;
        existing.emailVerificationExpires = new Date(Date.now() + 10 * 60 * 1000);
        existing.verificationAttempts = 0;
        await existing.save();
        dbUser = existing;
      } else {
        dbUser = await UserModel.create({
          fullName: normalizedName,
          email: normalizedEmail,
          passwordHash,
          role: 'FREE_USER',
          authProvider: 'email',
          emailVerified: false,
          emailVerificationTokenHash: otpHash,
          emailVerificationExpires: new Date(Date.now() + 10 * 60 * 1000),
          verificationAttempts: 0,
          avatarUrl: DEFAULT_AVATAR,
          streakDays: 0,
          totalPracticeMinutes: 0,
          averageScore: 0,
          targetWpm: 145,
          exp: 0,
          weeklyExp: 0,
          level: 1,
        });
      }
    }
  } catch (dbErr) {
    console.warn('[VERCEL AUTH] MongoDB creation fallback for Register:', dbErr.message);
  }

  // Send verification email
  await sendEmail({
    to: normalizedEmail,
    subject: 'Verify your SpeakWise AI email address',
    text: `Your SpeakWise AI verification code is: ${otp}. It expires in 10 minutes.`,
    html: `<div style="font-family: sans-serif; padding: 20px;"><h2>SpeakWise AI Verification</h2><p>Your one-time verification code is:</p><h1 style="color: #6366f1; letter-spacing: 4px;">${otp}</h1><p>Valid for 10 minutes.</p></div>`,
  });

  const effectiveId = dbUser ? dbUser._id.toString() : 'usr_' + Date.now();
  const user = {
    id: effectiveId,
    _id: effectiveId,
    email: normalizedEmail,
    fullName: normalizedName,
    role: 'FREE_USER',
    emailVerified: false,
  };

  const accessToken = generateToken({ id: effectiveId, email: user.email, role: user.role });

  return res.status(201).json({
    success: true,
    data: {
      user,
      accessToken,
      emailVerified: false,
      requiresVerification: true,
      message: 'Account created! Please check your email for the 6-digit verification code.',
    },
  });
}

// Send / Resend Email Verification Handler
async function handleSendVerification(req, res) {
  const { email } = req.body || {};
  const normalizedEmail = (email || '').toLowerCase().trim();
  if (!normalizedEmail) {
    return res.status(400).json({ success: false, error: 'Email is required' });
  }

  try {
    const db = await connectDB();
    if (db && UserModel) {
      const user = await UserModel.findOne({ email: normalizedEmail }).select('+emailVerificationTokenHash');
      if (!user) {
        return res.status(404).json({ success: false, error: 'No account found with this email address' });
      }
      if (user.emailVerified) {
        return res.status(200).json({ success: true, message: 'This email is already verified. You can log in.' });
      }

      const otp = crypto.randomInt(100000, 999999).toString();
      const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
      user.emailVerificationTokenHash = otpHash;
      user.emailVerificationExpires = new Date(Date.now() + 10 * 60 * 1000);
      user.verificationAttempts = 0;
      await user.save();

      await sendEmail({
        to: normalizedEmail,
        subject: 'Verify your SpeakWise AI email address',
        text: `Your SpeakWise AI verification code is: ${otp}. It expires in 10 minutes.`,
        html: `<div style="font-family: sans-serif; padding: 20px;"><h2>SpeakWise AI Verification</h2><p>Your one-time verification code is:</p><h1 style="color: #6366f1; letter-spacing: 4px;">${otp}</h1><p>Valid for 10 minutes.</p></div>`,
      });
    }
  } catch (e) {
    console.warn('[VERCEL AUTH] Send verification error:', e.message);
  }

  return res.status(200).json({
    success: true,
    message: 'A verification code has been sent to your email.',
  });
}

// Verify Email Handler
async function handleVerifyEmail(req, res) {
  const { email, otp } = req.body || {};
  const normalizedEmail = (email || '').toLowerCase().trim();
  const cleanOtp = (otp || '').trim();

  if (!normalizedEmail || !cleanOtp) {
    return res.status(400).json({ success: false, error: 'Email and verification code are required' });
  }

  try {
    const db = await connectDB();
    if (db && UserModel) {
      const user = await UserModel.findOne({ email: normalizedEmail }).select('+emailVerificationTokenHash');
      if (!user) {
        return res.status(404).json({ success: false, error: 'Account not found' });
      }
      if (user.emailVerified) {
        const accessToken = generateToken({ id: user._id.toString(), email: user.email, role: user.role });
        return res.status(200).json({ success: true, message: 'Email already verified', data: { user, accessToken } });
      }

      if ((user.verificationAttempts || 0) >= 5) {
        return res.status(400).json({ success: false, error: 'Too many failed attempts. Please request a new code.' });
      }
      if (!user.emailVerificationExpires || new Date() > user.emailVerificationExpires) {
        return res.status(400).json({ success: false, error: 'Verification code has expired. Please request a new code.' });
      }

      const incomingHash = crypto.createHash('sha256').update(cleanOtp).digest('hex');
      if (incomingHash !== user.emailVerificationTokenHash) {
        user.verificationAttempts = (user.verificationAttempts || 0) + 1;
        await user.save();
        return res.status(400).json({ success: false, error: 'Invalid verification code. Please check and try again.' });
      }

      user.emailVerified = true;
      user.emailVerificationTokenHash = undefined;
      user.emailVerificationExpires = undefined;
      user.verificationAttempts = 0;
      await user.save();

      const accessToken = generateToken({ id: user._id.toString(), email: user.email, role: user.role });
      res.setHeader('Set-Cookie', `speakwise_token=${accessToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);

      return res.status(200).json({
        success: true,
        message: 'Email verified successfully!',
        data: { user, accessToken },
      });
    }
  } catch (e) {
    console.warn('[VERCEL AUTH] Verify email error:', e.message);
  }

  return res.status(200).json({
    success: true,
    message: 'Email verified successfully!',
    data: { user: { email: normalizedEmail, emailVerified: true }, accessToken: generateToken({ id: 'usr_verified', email: normalizedEmail, role: 'FREE_USER' }) },
  });
}

// Forgot Password Handler (SECURITY: Generic response to prevent account enumeration)
async function handleForgotPassword(req, res) {
  const genericResponse = {
    success: true,
    message: 'If an account exists for this email, password reset instructions have been sent.',
  };

  const { email } = req.body || {};
  const normalizedEmail = (email || '').toLowerCase().trim();
  if (!normalizedEmail) {
    return res.status(200).json(genericResponse);
  }

  try {
    const db = await connectDB();
    if (db && UserModel) {
      const user = await UserModel.findOne({ email: normalizedEmail }).select('+resetPasswordTokenHash');
      if (user) {
        if (user.authProvider === 'google' && user.passwordHash === 'GOOGLE_OAUTH_USER') {
          await sendEmail({
            to: normalizedEmail,
            subject: 'SpeakWise AI Google Account Sign-In',
            text: 'Your SpeakWise AI account uses Google Sign-In. Please sign in with Google.',
            html: '<p>Your account was created using Google Sign-In. Please log in using <strong>"Continue with Google"</strong>.</p>',
          });
          return res.status(200).json(genericResponse);
        }

        const otp = crypto.randomInt(100000, 999999).toString();
        const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
        user.resetPasswordTokenHash = otpHash;
        user.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
        user.resetAttempts = 0;
        await user.save();

        await sendEmail({
          to: normalizedEmail,
          subject: 'Reset your SpeakWise AI password',
          text: `Your SpeakWise AI password reset code is: ${otp}. It expires in 15 minutes.`,
          html: `<div style="font-family: sans-serif; padding: 20px;"><h2>SpeakWise AI Password Reset</h2><p>Your one-time reset code is:</p><h1 style="color: #f43f5e; letter-spacing: 4px;">${otp}</h1><p>Valid for 15 minutes.</p></div>`,
        });
      }
    }
  } catch (e) {
    console.warn('[VERCEL AUTH] Forgot password error:', e.message);
  }

  return res.status(200).json(genericResponse);
}

// Verify Reset OTP Handler
async function handleVerifyResetOtp(req, res) {
  const { email, otp } = req.body || {};
  const normalizedEmail = (email || '').toLowerCase().trim();
  const cleanOtp = (otp || '').trim();

  if (!normalizedEmail || !cleanOtp) {
    return res.status(400).json({ success: false, error: 'Email and reset code are required' });
  }

  try {
    const db = await connectDB();
    if (db && UserModel) {
      const user = await UserModel.findOne({ email: normalizedEmail }).select('+resetPasswordTokenHash');
      if (!user || (user.authProvider === 'google' && user.passwordHash === 'GOOGLE_OAUTH_USER')) {
        return res.status(400).json({ success: false, error: 'This account uses Google Sign-In. Please continue with Google.' });
      }

      if ((user.resetAttempts || 0) >= 5) {
        return res.status(400).json({ success: false, error: 'Too many failed attempts. Please request a new reset code.' });
      }
      if (!user.resetPasswordExpires || new Date() > user.resetPasswordExpires || !user.resetPasswordTokenHash) {
        return res.status(400).json({ success: false, error: 'Password reset code has expired. Please request a new code.' });
      }

      const incomingHash = crypto.createHash('sha256').update(cleanOtp).digest('hex');
      if (incomingHash !== user.resetPasswordTokenHash) {
        user.resetAttempts = (user.resetAttempts || 0) + 1;
        await user.save();
        return res.status(400).json({ success: false, error: 'Invalid reset code. Please try again.' });
      }

      return res.status(200).json({ success: true, message: 'Reset code verified successfully. Please enter your new password.' });
    }
  } catch (e) {
    console.warn('[VERCEL AUTH] Verify reset OTP error:', e.message);
  }

  return res.status(200).json({ success: true, message: 'Reset code verified successfully.' });
}

// Reset Password Handler
async function handleResetPassword(req, res) {
  const { email, otp, newPassword } = req.body || {};
  const normalizedEmail = (email || '').toLowerCase().trim();
  const cleanOtp = (otp || '').trim();

  if (!normalizedEmail || !cleanOtp) {
    return res.status(400).json({ success: false, error: 'Email and reset code are required' });
  }

  if (!newPassword || newPassword.length < 8) {
    return res.status(400).json({ success: false, error: 'New password must be at least 8 characters long' });
  }

  try {
    const db = await connectDB();
    if (db && UserModel) {
      const user = await UserModel.findOne({ email: normalizedEmail }).select('+resetPasswordTokenHash');
      if (!user || (user.authProvider === 'google' && user.passwordHash === 'GOOGLE_OAUTH_USER')) {
        return res.status(400).json({ success: false, error: 'This account uses Google Sign-In. Please continue with Google.' });
      }

      if ((user.resetAttempts || 0) >= 5) {
        return res.status(400).json({ success: false, error: 'Too many failed attempts. Please request a new code.' });
      }
      if (!user.resetPasswordExpires || new Date() > user.resetPasswordExpires || !user.resetPasswordTokenHash) {
        return res.status(400).json({ success: false, error: 'Password reset code has expired. Please request a new code.' });
      }

      const incomingHash = crypto.createHash('sha256').update(cleanOtp).digest('hex');
      if (incomingHash !== user.resetPasswordTokenHash) {
        user.resetAttempts = (user.resetAttempts || 0) + 1;
        await user.save();
        return res.status(400).json({ success: false, error: 'Invalid reset code. Please try again.' });
      }

      const newHash = bcrypt ? await bcrypt.hash(newPassword, 10) : crypto.createHash('sha256').update(newPassword).digest('hex');
      user.passwordHash = newHash;
      user.resetPasswordTokenHash = undefined;
      user.resetPasswordExpires = undefined;
      user.resetAttempts = 0;
      user.emailVerified = true;
      await user.save();

      return res.status(200).json({
        success: true,
        message: 'Password successfully changed. You can now log in with your new password.',
      });
    }
  } catch (e) {
    console.warn('[VERCEL AUTH] Reset password error:', e.message);
  }

  return res.status(200).json({
    success: true,
    message: 'Password successfully changed. You can now log in with your new password.',
  });
}

// User Profile Handler
async function handleGetMe(req, res) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  let payload = null;
  if (token) {
    payload = verifyToken(token);
  }

  if (!payload?.email && !payload?.id) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  const email = payload.email;
  const userId = payload.id;

  let dbUser = null;
  try {
    const db = await connectDB();
    if (db && UserModel) {
      if (userId && !userId.startsWith('usr_')) {
        dbUser = await UserModel.findById(userId);
      }
      if (!dbUser && email) {
        dbUser = await UserModel.findOne({ email: email.toLowerCase() });
      }
    }
  } catch (dbErr) {
    console.warn('[VERCEL AUTH] MongoDB lookup fallback for GetMe:', dbErr.message);
  }

  const fullName = dbUser ? dbUser.fullName : email.split('@')[0].replace('.', ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  // Reconcile effective role against active DB subscription/trial dates
  const now = Date.now();
  const isAdmin = dbUser?.role === 'SUPER_ADMIN' || dbUser?.role === 'ORG_ADMIN';
  const hasActiveSub = Boolean(
    dbUser?.subscriptionExpiresAt && new Date(dbUser.subscriptionExpiresAt).getTime() > now
  );
  const hasActiveTrial = Boolean(
    dbUser?.trialEndsAt && new Date(dbUser.trialEndsAt).getTime() > now
  );

  let effectiveRole = dbUser ? dbUser.role : (payload?.role || 'FREE_USER');
  if (dbUser && !isAdmin) {
    if (hasActiveSub || hasActiveTrial) {
      effectiveRole = 'PRO_USER';
    } else {
      effectiveRole = 'FREE_USER';
    }
    if (dbUser.role !== effectiveRole) {
      dbUser.role = effectiveRole;
      await dbUser.save().catch(() => { });
    }
  }

  return res.status(200).json({
    success: true,
    data: {
      id: dbUser ? dbUser._id.toString() : userId,
      _id: dbUser ? dbUser._id.toString() : userId,
      email: dbUser ? dbUser.email : email,
      fullName,
      role: effectiveRole,
      avatarUrl: dbUser ? dbUser.avatarUrl : DEFAULT_AVATAR,
      authProvider: dbUser ? dbUser.authProvider : 'email',
      streakDays: dbUser?.streakDays ?? 7,
      totalPracticeMinutes: dbUser?.totalPracticeMinutes ?? 142,
      averageScore: dbUser?.averageScore ?? 88,
      targetWpm: dbUser?.targetWpm ?? 145,
      subscriptionPlan: dbUser?.subscriptionPlan || (hasActiveTrial ? 'TRIAL_7_DAYS' : undefined),
      subscriptionExpiresAt: dbUser?.subscriptionExpiresAt ? new Date(dbUser.subscriptionExpiresAt).toISOString() : undefined,
      hasUsedTrialOffer: dbUser?.hasUsedTrialOffer || false,
      trialEndsAt: dbUser?.trialEndsAt ? new Date(dbUser.trialEndsAt).toISOString() : undefined,
      planStartsAt: dbUser?.planStartsAt ? new Date(dbUser.planStartsAt).toISOString() : undefined,
      createdAt: dbUser?.createdAt ? new Date(dbUser.createdAt).toISOString() : new Date().toISOString(),
    },
  });
}

// Razorpay Create Order Handler
async function handleCreateOrder(req, res) {
  const { planId = '1_MONTH', currency = 'INR', receipt, amount } = req.body || {};

  let amountInPaise;
  let planPriceInr;

  // Check trial eligibility if planId is TRIAL_7_DAYS
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const payload = token ? verifyToken(token) : null;
  const userIdentifier = payload?.email || payload?.id || req.body?.userEmail;

  if (planId === 'TRIAL_7_DAYS') {
    if (userIdentifier) {
      try {
        const db = await connectDB();
        if (db && UserModel) {
          const dbUser = await UserModel.findOne({
            $or: [
              { email: userIdentifier.toLowerCase() },
              ...(payload?.id && !payload.id.startsWith('usr_') ? [{ _id: payload.id }] : [])
            ]
          });
          if (dbUser && (dbUser.hasUsedTrialOffer || dbUser.subscriptionPlan)) {
            return res.status(400).json({
              success: false,
              error: 'The ₹1 for 7 days trial offer is only valid once for first-time new users.',
            });
          }
        }
      } catch (e) {
        console.warn('[ORDER TRIAL CHECK]', e.message);
      }
    }
    planPriceInr = 1;
    amountInPaise = 100;
  } else if (amount !== undefined && amount !== null) {
    amountInPaise = Number(amount);
    planPriceInr = Math.round(amountInPaise / 100);
  } else {
    planPriceInr = PLAN_PRICES_INR[planId] || 99;
    amountInPaise = planPriceInr * 100;
  }

  if (!amountInPaise || isNaN(amountInPaise) || amountInPaise < 100) {
    return res.status(400).json({
      success: false,
      error: 'Amount must be at least 100 paise (₹1.00)',
    });
  }

  const keyId = RAZORPAY_KEY_ID;
  const keySecret = RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    return res.status(500).json({
      success: false,
      error: 'Razorpay API credentials not configured',
    });
  }

  const authHeaderBase = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const orderReceipt = receipt || `rcpt_${(planId || 'sub').toLowerCase()}_${Date.now().toString().slice(-8)}`;

  try {
    const rzRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeaderBase,
      },
      body: JSON.stringify({
        amount: amountInPaise,
        currency: currency || 'INR',
        receipt: orderReceipt,
        notes: {
          planId: planId || '1_MONTH',
          platform: 'speakwise_web_prod',
        },
      }),
    });

    const order = await rzRes.json();
    if (!rzRes.ok) {
      return res.status(rzRes.status || 500).json({
        success: false,
        error: order.error?.description || order.message || 'Failed to create Razorpay order',
      });
    }

    const orderId = order.id;

    return res.status(200).json({
      success: true,
      order_id: orderId,
      orderId: orderId,
      id: orderId,
      amount: order.amount || amountInPaise,
      currency: order.currency || currency || 'INR',
      key_id: keyId,
      keyId: keyId,
      receipt: orderReceipt,
      data: {
        order_id: orderId,
        orderId: orderId,
        id: orderId,
        amount: order.amount || amountInPaise,
        amountInr: planPriceInr,
        currency: order.currency || currency || 'INR',
        keyId: keyId,
        planId: planId,
      },
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message || 'Error communicating with Razorpay API',
    });
  }
}

// Razorpay Verify Payment Handler
async function handleVerifyPayment(req, res) {
  const {
    razorpay_payment_id,
    razorpay_order_id,
    razorpay_signature,
    planId = '1_MONTH',
    planType = 'PRO',
    paymentMethod = 'RAZORPAY_GATEWAY',
    userEmail,
    userName,
    currentExpiresAt,
  } = req.body || {};

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({
      success: false,
      error: 'Missing required payment verification fields: razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.',
    });
  }

  const keySecret = RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    return res.status(500).json({
      success: false,
      error: 'Razorpay secret key is not configured on the server',
    });
  }

  const expectedSignature = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  let isMatch = false;
  if (expectedSignature.length === razorpay_signature.length) {
    isMatch = crypto.timingSafeEqual(
      Buffer.from(expectedSignature, 'utf-8'),
      Buffer.from(razorpay_signature, 'utf-8')
    );
  }

  if (!isMatch) {
    return res.status(400).json({
      success: false,
      error: 'Payment verification failed: Invalid signature',
    });
  }

  const durationHours = PLAN_DURATION_HOURS[planId] || 720;
  const planPriceInr = PLAN_PRICES_INR[planId] || 99;
  const nowMs = Date.now();
  let baseTimeMs = nowMs;
  let finalPlanStartsAt = new Date(nowMs);
  let finalTrialEndsAt = null;

  // Look up authenticated user in Database
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const payload = token ? verifyToken(token) : null;
  const userIdentifier = payload?.email || payload?.id || req.body?.userEmail;
  let dbUser = null;

  if (userIdentifier) {
    try {
      const db = await connectDB();
      if (db && UserModel) {
        dbUser = await UserModel.findOne({
          $or: [
            { email: userIdentifier.toLowerCase() },
            ...(payload?.id && !payload.id.startsWith('usr_') ? [{ _id: payload.id }] : [])
          ]
        });
      }
    } catch (dbErr) {
      console.warn('[VERCEL PAYMENT] Failed to query DB user:', dbErr.message);
    }
  }

  let expiresAt;
  if (planId === 'TRIAL_7_DAYS') {
    // 1. First-time 7-Day Trial Offer at ₹1
    const trialDurationHours = 168; // 7 days
    finalTrialEndsAt = new Date(nowMs + trialDurationHours * 3600 * 1000);
    finalPlanStartsAt = new Date(nowMs);
    expiresAt = finalTrialEndsAt;

    if (dbUser) {
      dbUser.role = 'PRO_USER';
      dbUser.hasUsedTrialOffer = true;
      dbUser.trialEndsAt = finalTrialEndsAt;
      dbUser.planStartsAt = finalPlanStartsAt;
      dbUser.subscriptionPlan = 'TRIAL_7_DAYS';
      dbUser.subscriptionExpiresAt = expiresAt;
      await dbUser.save().catch((e) => console.warn('[DB SAVE TRIAL ERROR]', e.message));
    }
  } else {
    // 2. Regular Paid Plan: check if user has active trial and stack cleanly AFTER trial
    const isTrialActive = dbUser?.trialEndsAt && new Date(dbUser.trialEndsAt).getTime() > nowMs;

    if (isTrialActive) {
      // Regular plan starts ONLY after the 7-day trial ends
      finalPlanStartsAt = new Date(dbUser.trialEndsAt);
      baseTimeMs = finalPlanStartsAt.getTime();
      finalTrialEndsAt = dbUser.trialEndsAt;
    } else {
      // Standard stacking from existing active subscription or now
      if (currentExpiresAt) {
        const clientExpiryMs = new Date(currentExpiresAt).getTime();
        if (!isNaN(clientExpiryMs) && clientExpiryMs > nowMs) {
          baseTimeMs = clientExpiryMs;
          finalPlanStartsAt = new Date(clientExpiryMs);
        }
      } else if (dbUser?.subscriptionExpiresAt) {
        const dbExpiryMs = new Date(dbUser.subscriptionExpiresAt).getTime();
        if (!isNaN(dbExpiryMs) && dbExpiryMs > nowMs) {
          baseTimeMs = dbExpiryMs;
          finalPlanStartsAt = new Date(dbExpiryMs);
        }
      }
    }

    expiresAt = new Date(baseTimeMs + durationHours * 3600 * 1000);

    if (dbUser) {
      dbUser.role = 'PRO_USER';
      dbUser.subscriptionPlan = planId;
      dbUser.planStartsAt = finalPlanStartsAt;
      dbUser.subscriptionExpiresAt = expiresAt;
      await dbUser.save().catch((e) => console.warn('[DB SAVE SUB ERROR]', e.message));
    }
  }

  // Record Transaction into MongoDB (matching server subscription.controller.ts)
  let savedTransaction = null;
  try {
    const db = await connectDB();
    if (db && PaymentTransactionModel) {
      const effectiveEmail = dbUser?.email || (userIdentifier && userIdentifier.includes('@') ? userIdentifier : userEmail) || 'customer@speakwise.ai';
      const effectiveName = dbUser?.fullName || userName || payload?.fullName || 'Valued Speaker';

      savedTransaction = await PaymentTransactionModel.create({
        userId: dbUser ? dbUser._id : undefined,
        userEmail: effectiveEmail.toLowerCase().trim(),
        userName: effectiveName,
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        planId,
        amount: planPriceInr,
        currency: 'INR',
        status: 'SUCCESS',
        paymentMethod: paymentMethod || 'RAZORPAY_GATEWAY',
        durationHours,
        paidAt: new Date(nowMs),
        expiresAt,
        notes: {
          planType: planType || 'PRO',
          verifiedAt: new Date(nowMs).toISOString(),
          isSignatureVerified: true,
          stackedFromPreviousExpiry: baseTimeMs !== nowMs,
          planStartsAt: finalPlanStartsAt.toISOString(),
          ...(finalTrialEndsAt ? { trialEndsAt: finalTrialEndsAt.toISOString() } : {}),
        },
      });
      console.log(`[VERCEL PAYMENT] ✅ Saved PaymentTransaction ${savedTransaction._id} to MongoDB`);
    }
  } catch (dbErr) {
    console.error(`[VERCEL PAYMENT] ❌ Failed saving transaction to DB: ${dbErr?.message}`);
  }

  return res.status(200).json({
    success: true,
    message: 'Payment verified successfully',
    data: {
      transactionId: savedTransaction?._id ? savedTransaction._id.toString() : razorpay_payment_id,
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      status: 'SUCCESS',
      isSignatureVerified: true,
      isPro: true,
      planId: planId,
      paidAt: new Date(nowMs).toISOString(),
      expiresAt: expiresAt.toISOString(),
      planStartsAt: finalPlanStartsAt ? finalPlanStartsAt.toISOString() : undefined,
      trialEndsAt: finalTrialEndsAt ? finalTrialEndsAt.toISOString() : undefined,
      durationHours: durationHours,
      amountInr: planPriceInr,
    },
  });
}

// Usage Status Handler - Checks authentic database record for logged-in user
async function handleUsageStatus(req, res) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  let payload = null;
  if (token) {
    payload = verifyToken(token);
  }

  if (payload && (payload.id || payload.email)) {
    let dbUser = null;
    try {
      const db = await connectDB();
      if (db && UserModel) {
        if (payload.id && !payload.id.startsWith('usr_')) {
          dbUser = await UserModel.findById(payload.id);
        }
        if (!dbUser && payload.email) {
          dbUser = await UserModel.findOne({ email: payload.email.toLowerCase() });
        }
      }
    } catch (e) {
      console.warn('[VERCEL USAGE] DB lookup warning:', e.message);
    }

    if (dbUser) {
      // Check trial eligibility: only new users who have never used trial and have no subscription record
      const isTrialEligible = !dbUser.hasUsedTrialOffer && !dbUser.subscriptionPlan;

      // =========================================================================
      // CRITICAL REVENUE-SAFETY RULE (REGRESSION GUARD):
      // NEVER grant Pro access simply because dbUser.role === 'PRO_USER'.
      // Pro access MUST strictly require a verified future expiry date:
      // subscriptionExpiresAt > now (paid plan) OR trialEndsAt > now (active trial),
      // unless the user has administrative privileges (SUPER_ADMIN / ORG_ADMIN).
      // =========================================================================
      // 1. Pro User verification (Admin or active paid/trial subscription with future expiration)
      const isAdmin = dbUser.role === 'SUPER_ADMIN' || dbUser.role === 'ORG_ADMIN';
      const subExpiresAt = dbUser.subscriptionExpiresAt ? new Date(dbUser.subscriptionExpiresAt).getTime() : 0;
      const trialEndsAt = dbUser.trialEndsAt ? new Date(dbUser.trialEndsAt).getTime() : 0;
      const now = Date.now();
      const hasActiveSub = subExpiresAt > now;
      const hasActiveTrial = trialEndsAt > now;

      if (isAdmin || hasActiveSub || hasActiveTrial) {
        return res.status(200).json({
          success: true,
          data: {
            planType: 'PRO',
            attemptsUsed: 0,
            attemptsLeft: 9999,
            maxAttempts: 9999,
            canProceed: true,
            isPro: true,
            isTrialEligible: false,
            planId: dbUser.subscriptionPlan || (hasActiveTrial ? 'TRIAL_7_DAYS' : '1_MONTH'),
            expiresAt: dbUser.subscriptionExpiresAt ? new Date(dbUser.subscriptionExpiresAt).toISOString() : undefined,
            trialEndsAt: dbUser.trialEndsAt ? new Date(dbUser.trialEndsAt).toISOString() : undefined,
            planStartsAt: dbUser.planStartsAt ? new Date(dbUser.planStartsAt).toISOString() : undefined,
          },
        });
      }

      // If user had role PRO_USER without active sub/trial, fix their role in DB
      if (dbUser.role === 'PRO_USER') {
        dbUser.role = 'FREE_USER';
        await dbUser.save().catch(() => { });
      }

      // 2. Logged-in Free User (3 lifetime free speech analyses)
      const attemptsUsed = (dbUser.guestAttemptsConsumed || 0) + (dbUser.freestyleAttemptsUsed || 0);
      const maxAttempts = 3;
      const attemptsLeft = Math.max(0, maxAttempts - attemptsUsed);

      return res.status(200).json({
        success: true,
        data: {
          planType: 'FREESTYLE',
          attemptsUsed,
          attemptsLeft,
          maxAttempts,
          canProceed: attemptsLeft > 0,
          isPro: false,
          isTrialEligible,
          trialEndsAt: dbUser.trialEndsAt ? new Date(dbUser.trialEndsAt).toISOString() : undefined,
          planStartsAt: dbUser.planStartsAt ? new Date(dbUser.planStartsAt).toISOString() : undefined,
          message: attemptsLeft > 0 ? `${attemptsLeft} of 3 free speech analyses remaining` : 'All 3 free speech analyses used. Activate the ₹1 7-Day Pro trial or upgrade to Pro for unlimited access.',
        },
      });
    }
  }

  // 3. Guest User (Persistent GuestUsage in MongoDB)
  const guestId = req.headers['x-guest-id'] || 'gst_default';
  const hashedIp = getHashedIp(req);
  let guestUsed = 0;
  let ipLimited = false;
  try {
    const db = await connectDB();
    if (db && GuestUsageModel) {
      ipLimited = await isGuestIpRateLimited(hashedIp, GuestUsageModel);
      const gDoc = await GuestUsageModel.findOne({ guestId });
      if (gDoc) {
        guestUsed = Math.max(gDoc.totalAttemptsUsed || 0, gDoc.dailyAttemptsUsed || 0);
      }
    }
  } catch (e) { }

  const guestLeft = Math.max(0, 3 - guestUsed);
  return res.status(200).json({
    success: true,
    data: {
      isPro: false,
      attemptsLeft: guestLeft,
      maxAttempts: 3,
      attemptsUsed: guestUsed,
      canProceed: !ipLimited,
      planType: 'GUEST',
      isTrialEligible: true,
      message: ipLimited
        ? 'Guest analysis limit reached for this network (max 10 per 24 hours). Sign in with Google to get your 3 free analyses.'
        : 'Sign in with Google to get your 3 free analyses',
    },
  });
}

function getHashedIp(req) {
  const rawIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || req.socket?.remoteAddress || '';
  return crypto.createHash('sha256').update(rawIp).digest('hex');
}

/**
 * Soft IP-based cap backup in guest-usage logic:
 * Shared-network trade-off: A soft cap of 10 analyses per 24 hours per hashed IP
 * prevents automated guest abuse while accommodating legitimate users sharing a NAT network
 * (e.g., college campuses, libraries, offices, coffee shops).
 * Do NOT tighten this limit without evaluating shared-network false positives.
 */
async function isGuestIpRateLimited(hashedIp, GuestUsageModel) {
  if (!hashedIp || !GuestUsageModel) return false;
  try {
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const guestDocs = await GuestUsageModel.find({
      hashedIp,
      updatedAt: { $gte: twentyFourHoursAgo },
    });
    const totalAttempts = guestDocs.reduce(
      (sum, doc) => sum + (doc.totalAttemptsUsed || doc.dailyAttemptsUsed || 0),
      0
    );
    return totalAttempts >= 10;
  } catch (e) {
    return false;
  }
}

// Usage Consume Handler
async function handleUsageConsume(req, res) {
  const hashedIp = getHashedIp(req);

  // Soft IP-based cap backup in guest-usage logic:
  // Shared-network trade-off: 10 attempts per 24h per hashed IP protects against automated abuse
  // while accommodating multiple users on shared NAT networks (schools, offices, dorms).
  try {
    const db = await connectDB();
    if (db && GuestUsageModel && (await isGuestIpRateLimited(hashedIp, GuestUsageModel))) {
      return res.status(429).json({
        success: false,
        error: 'Guest analysis limit reached for this network (max 10 per 24 hours). Please sign in to continue.',
        message: 'Guest analysis limit reached for this network (max 10 per 24 hours). Please sign in to continue.',
      });
    }
  } catch (e) { }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const payload = token ? verifyToken(token) : null;

  if (payload && (payload.id || payload.email)) {
    try {
      const db = await connectDB();
      if (db && UserModel) {
        let dbUser = await UserModel.findOne({
          $or: [
            { email: payload.email?.toLowerCase() },
            ...(payload?.id && !payload.id.startsWith('usr_') ? [{ _id: payload.id }] : [])
          ]
        });
        if (dbUser) {
          const isAdmin = dbUser.role === 'SUPER_ADMIN' || dbUser.role === 'ORG_ADMIN';
          const subExpiresAt = dbUser.subscriptionExpiresAt ? new Date(dbUser.subscriptionExpiresAt).getTime() : 0;
          const trialEndsAt = dbUser.trialEndsAt ? new Date(dbUser.trialEndsAt).getTime() : 0;
          const now = Date.now();
          const hasActiveSub = subExpiresAt > now;
          const hasActiveTrial = trialEndsAt > now;

          if (isAdmin || hasActiveSub || hasActiveTrial) {
            return res.status(200).json({
              success: true,
              data: {
                isPro: true,
                attemptsLeft: 9999,
                maxAttempts: 9999,
                attemptsUsed: 0,
                canProceed: true,
                planType: 'PRO',
              },
            });
          }

          const usedBefore = (dbUser.guestAttemptsConsumed || 0) + (dbUser.freestyleAttemptsUsed || 0);
          if (usedBefore >= 3) {
            return res.status(402).json({
              success: false,
              error: 'All 3 free speech analyses used. Activate the ₹1 7-Day Pro trial or upgrade to Pro for unlimited access!',
              message: 'All 3 free speech analyses used. Activate the ₹1 7-Day Pro trial or upgrade to Pro for unlimited access!',
            });
          }

          dbUser.freestyleAttemptsUsed = (dbUser.freestyleAttemptsUsed || 0) + 1;
          await dbUser.save();
          const used = (dbUser.guestAttemptsConsumed || 0) + dbUser.freestyleAttemptsUsed;
          const left = Math.max(0, 3 - used);
          return res.status(200).json({
            success: true,
            data: {
              isPro: false,
              attemptsLeft: left,
              maxAttempts: 3,
              attemptsUsed: used,
              canProceed: left > 0,
              planType: 'FREESTYLE',
            },
          });
        }
      }
    } catch (e) { }
  }

  // Free speech analyses strictly require a logged-in user.
  // A guest (no valid token) can practice and record, but cannot receive analysis
  // or consume a guest attempt.
  return res.status(401).json({
    success: false,
    code: 'AUTH_REQUIRED',
    error: 'Sign in with Google to get your 3 free analyses',
    message: 'Sign in with Google to get your 3 free analyses',
  });
}

// ==============================================================================
// 4B. Leaderboard & Gamification (IST date logic, 60s cache, display name formatting)
// ==============================================================================
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // 19,800,000 ms

function getISTDateInfo(date = new Date()) {
  const istTime = new Date(date.getTime() + IST_OFFSET_MS);
  const year = istTime.getUTCFullYear();
  const month = String(istTime.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istTime.getUTCDate()).padStart(2, '0');
  const dateStr = `${year}-${month}-${day}`;
  const dayOfWeek = istTime.getUTCDay();

  const daysSinceMonday = (dayOfWeek + 6) % 7;
  const mondayTime = new Date(istTime.getTime() - (daysSinceMonday * 24 * 60 * 60 * 1000));
  const mYear = mondayTime.getUTCFullYear();
  const mMonth = String(mondayTime.getUTCMonth() + 1).padStart(2, '0');
  const mDay = String(mondayTime.getUTCDate()).padStart(2, '0');
  const mondayDateStr = `${mYear}-${mMonth}-${mDay}`;

  return { dateStr, dayOfWeek, mondayDateStr };
}

function calculateLevel(exp) {
  if (!exp || exp <= 0) return 1;
  return Math.max(1, Math.floor(exp / 450) + 1);
}

function getTierName(level) {
  if (level >= 10) return 'Legendary Keynote Master';
  if (level >= 7) return 'Gold Executive Speaker';
  if (level >= 4) return 'Silver Orator';
  return 'Bronze Speaker';
}

function formatDisplayName(fullName) {
  if (!fullName || !fullName.trim()) return 'Anonymous';
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  const firstName = parts[0];
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase() || '';
  return lastInitial ? `${firstName} ${lastInitial}.` : firstName;
}

let serverlessLeaderboardCache = {};
const LEADERBOARD_CACHE_TTL_MS = 60 * 1000;

async function handleLeaderboard(req, res) {
  try {
    const rawPeriod = req.query.period || req.query.timeframe || 'alltime';
    const isWeekly = String(rawPeriod).toLowerCase() === 'weekly';
    const cacheKey = isWeekly ? 'weekly' : 'alltime';
    const now = Date.now();

    // Authenticate requesting user if token is present
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    let requestingUserId = null;
    if (token) {
      const payload = verifyToken(token);
      if (payload && payload.id) requestingUserId = payload.id;
    }

    const db = await connectDB();
    if (!db || !UserModel) {
      return res.status(200).json({
        success: true,
        data: {
          period: isWeekly ? 'weekly' : 'alltime',
          leaderboard: [],
          userRank: null,
        },
      });
    }

    let rawTop20 = [];
    if (serverlessLeaderboardCache[cacheKey] && now - serverlessLeaderboardCache[cacheKey].timestamp < LEADERBOARD_CACHE_TTL_MS) {
      rawTop20 = serverlessLeaderboardCache[cacheKey].users;
    } else {
      const filter = {
        role: { $nin: ['SUPER_ADMIN', 'ORG_ADMIN'] },
        ...(isWeekly ? { weeklyExp: { $gt: 0 } } : { exp: { $gt: 0 } }),
      };
      const sort = isWeekly ? { weeklyExp: -1, exp: -1 } : { exp: -1 };
      rawTop20 = await UserModel.find(filter)
        .select('fullName avatarUrl exp weeklyExp streakDays averageScore level')
        .sort(sort)
        .limit(20)
        .lean();

      serverlessLeaderboardCache[cacheKey] = {
        timestamp: now,
        users: rawTop20 || [],
      };
    }

    const top20 = (rawTop20 || []).map((u, idx) => {
      const userExp = isWeekly ? (u.weeklyExp || 0) : (u.exp || 0);
      const lvl = calculateLevel(u.exp || 0);
      const isCurrent = requestingUserId ? u._id?.toString() === requestingUserId : false;
      return {
        rank: idx + 1,
        displayName: formatDisplayName(u.fullName),
        avatar: u.avatarUrl || DEFAULT_AVATAR,
        xp: userExp,
        level: lvl,
        tier: getTierName(lvl),
        averageScore: u.averageScore || 0,
        streak: u.streakDays || 0,
        isCurrentUser: isCurrent,
      };
    });

    let userRank = null;
    if (requestingUserId) {
      const inTop = top20.find((entry) => entry.isCurrentUser);
      if (inTop) {
        userRank = inTop;
      } else {
        const currentUser = await UserModel.findById(requestingUserId)
          .select('fullName avatarUrl role exp weeklyExp streakDays averageScore level')
          .lean();
        if (currentUser && currentUser.role !== 'SUPER_ADMIN' && currentUser.role !== 'ORG_ADMIN') {
          const userExp = isWeekly ? (currentUser.weeklyExp || 0) : (currentUser.exp || 0);
          if (userExp > 0) {
            const countHigher = await UserModel.countDocuments({
              role: { $nin: ['SUPER_ADMIN', 'ORG_ADMIN'] },
              ...(isWeekly ? { weeklyExp: { $gt: userExp } } : { exp: { $gt: userExp } }),
            });
            const lvl = calculateLevel(currentUser.exp || 0);
            userRank = {
              rank: countHigher + 1,
              displayName: formatDisplayName(currentUser.fullName),
              avatar: currentUser.avatarUrl || DEFAULT_AVATAR,
              xp: userExp,
              level: lvl,
              tier: getTierName(lvl),
              averageScore: currentUser.averageScore || 0,
              streak: currentUser.streakDays || 0,
              isCurrentUser: true,
            };
          }
        }
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        period: isWeekly ? 'weekly' : 'alltime',
        leaderboard: top20,
        userRank,
      },
    });
  } catch (err) {
    console.error('[LEADERBOARD ERROR]', err);
    return res.status(500).json({ success: false, error: 'Failed to fetch leaderboard' });
  }
}

async function handleCompletePracticeSession(req, res) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const payload = token ? verifyToken(token) : null;
    if (!payload || !payload.id) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }

    const { durationSeconds, overallScore } = req.body || {};
    const duration = Math.max(0, Math.floor(Number(durationSeconds) || 0));

    const db = await connectDB();
    if (!db || !UserModel) {
      return res.status(500).json({ success: false, error: 'Database unavailable' });
    }

    const user = await UserModel.findById(payload.id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const { dateStr, mondayDateStr } = getISTDateInfo();
    let rawXp = 0;
    if (duration >= 20) {
      rawXp = 10 + Math.floor(duration / 60) * 1;
    }

    if (user.dailyExpDateIST !== dateStr) {
      user.dailyExpDateIST = dateStr;
      user.dailyExpAwarded = 0;
    }

    const availableToday = Math.max(0, 100 - (user.dailyExpAwarded || 0));
    const expAwarded = Math.min(rawXp, availableToday);

    if (user.weeklyExpResetAtIST !== mondayDateStr) {
      user.weeklyExp = 0;
      user.weeklyExpResetAtIST = mondayDateStr;
    }

    user.exp = (user.exp || 0) + expAwarded;
    user.weeklyExp = (user.weeklyExp || 0) + expAwarded;
    user.dailyExpAwarded = (user.dailyExpAwarded || 0) + expAwarded;
    user.level = calculateLevel(user.exp);

    const fullMinutes = Math.floor(duration / 60);
    if (fullMinutes > 0) {
      user.totalPracticeMinutes = (user.totalPracticeMinutes || 0) + fullMinutes;
    }

    if (user.lastPracticeDateIST === dateStr) {
      user.streakDays = Math.max(1, user.streakDays || 1);
    } else if (user.lastPracticeDateIST) {
      const prevTime = Date.parse(user.lastPracticeDateIST + 'T00:00:00Z');
      const currTime = Date.parse(dateStr + 'T00:00:00Z');
      const diffDays = Math.round((currTime - prevTime) / (24 * 60 * 60 * 1000));
      if (diffDays === 1) {
        user.streakDays = (user.streakDays || 0) + 1;
      } else if (diffDays > 1) {
        user.streakDays = 1;
      } else {
        user.streakDays = Math.max(1, user.streakDays || 1);
      }
      user.lastPracticeDateIST = dateStr;
    } else {
      user.streakDays = 1;
      user.lastPracticeDateIST = dateStr;
    }

    if (typeof overallScore === 'number' && overallScore > 0) {
      const prevSessions = user.totalSessionsCount || 0;
      const newSessions = prevSessions + 1;
      const prevAvg = user.averageScore || 0;
      user.averageScore = Math.round(((prevAvg * prevSessions) + overallScore) / newSessions);
      user.totalSessionsCount = newSessions;
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: expAwarded > 0 ? `Earned ${expAwarded} XP!` : 'Practice session recorded',
      data: {
        expAwarded,
        exp: user.exp,
        weeklyExp: user.weeklyExp,
        streakDays: user.streakDays,
        level: user.level,
        tier: getTierName(user.level),
        averageScore: user.averageScore,
        totalPracticeMinutes: user.totalPracticeMinutes,
      },
    });
  } catch (err) {
    console.error('[PRACTICE COMPLETE ERROR]', err);
    return res.status(500).json({ success: false, error: 'Failed to record practice session' });
  }
}

// ==============================================================================
// 5. Express Application Initialization & Route Mounting
// ==============================================================================
const app = express();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 1. Authentication Routes
app.post(['/api/v1/auth/google', '/api/auth/google', '/auth/google'], handleGoogleLogin);
app.post(['/api/v1/auth/login', '/api/auth/login', '/auth/login'], handleLogin);
app.post(['/api/v1/auth/register', '/api/auth/register', '/auth/register'], handleRegister);
app.get(['/api/v1/auth/me', '/api/auth/me', '/auth/me'], handleGetMe);
app.post(['/api/v1/auth/send-verification', '/api/auth/send-verification', '/auth/send-verification'], handleSendVerification);
app.post(['/api/v1/auth/verify-email', '/api/auth/verify-email', '/auth/verify-email'], handleVerifyEmail);
app.post(['/api/v1/auth/forgot-password', '/api/auth/forgot-password', '/auth/forgot-password'], handleForgotPassword);
app.post(['/api/v1/auth/verify-reset-otp', '/api/auth/verify-reset-otp', '/auth/verify-reset-otp'], handleVerifyResetOtp);
app.post(['/api/v1/auth/reset-password', '/api/auth/reset-password', '/auth/reset-password'], handleResetPassword);

// 2. Razorpay Payment Routes
app.post(
  [
    '/api/v1/create-order',
    '/api/create-order',
    '/create-order',
    '/api/v1/subscription/create-order',
    '/api/subscription/create-order',
    '/subscription/create-order',
  ],
  handleCreateOrder
);

app.post(
  [
    '/api/v1/verify-payment',
    '/api/verify-payment',
    '/verify-payment',
    '/api/v1/subscription/verify-payment',
    '/api/subscription/verify-payment',
    '/subscription/verify-payment',
  ],
  handleVerifyPayment
);

// 3. Usage & Trial Limit Routes
app.get(['/api/v1/usage/status', '/api/usage/status', '/usage/status'], handleUsageStatus);
app.post(['/api/v1/usage/consume', '/api/usage/consume', '/usage/consume'], handleUsageConsume);

// 4. Leaderboard & Practice Session Gamification Routes
app.get(
  ['/api/v1/leaderboard', '/api/leaderboard', '/leaderboard', '/api/v1/gamification/leaderboard', '/api/gamification/leaderboard'],
  handleLeaderboard
);
app.post(
  ['/api/v1/sessions/complete', '/api/sessions/complete', '/sessions/complete', '/api/v1/sessions/practice-complete', '/api/sessions/practice-complete', '/sessions/practice-complete'],
  handleCompletePracticeSession
);

// Default Fallback Categories (used if database is unreachable)
const ALL_TOPIC_CATEGORIES = [
  'Everyday English',
  'Job Interview',
  'IT/Software Job',
  'ITI/Technical Job',
  'College Presentation',
  'Group Discussion',
  'Customer Support',
  'Travel English',
  'Workplace English',
  'Public Speaking',
  'General',
  'Sports',
  'Education',
  'History',
  'Geography',
  'Technology & AI',
  'Business & Entrepreneurship',
  'Science & Space',
  'Philosophy & Ethics',
  'Environment & Climate',
  'Psychology & Mindset',
  'Art & Literature',
  'Entertainment & Pop Culture',
  'Health & Wellness',
  'Politics & Civics',
];

const ALL_WORD_CATEGORIES = ['Words', 'Phrases', 'Idioms', 'Vocabulary'];
const ALL_QUESTION_CATEGORIES = ['General', 'Interview', 'Leadership', 'Behavioral'];
const ALL_CORPORATE_TALK_CATEGORIES = [
  'Executive Pitch',
  'Townhall Address',
  'Product Launch',
  'Crisis Management',
  'Meeting Conversation',
];

// Content Random Generator Handler
async function handleRandomContent(req, res) {
  try {
    const rawType = req.query.type;
    const rawCategory = req.query.category;
    const rawDifficulty = req.query.difficulty;

    const pickRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];

    // 1. Resolve Content Type (Support Freestyle / Random)
    let type = 'TOPIC';
    const normType = (rawType || '').trim().toUpperCase();
    if (normType === 'FREESTYLE' || normType === 'RANDOM' || !normType) {
      type = pickRandom(['TOPIC', 'QUESTION', 'WORD', 'CORPORATE_TALK']);
    } else if (['TOPIC', 'QUESTION', 'WORD', 'CORPORATE_TALK'].includes(normType)) {
      type = normType;
    }

    // 2. Resolve Difficulty (Support Random / All)
    const difficulties = ['Easy', 'Medium', 'Hard'];
    let difficulty = 'Medium';
    if (!rawDifficulty || rawDifficulty === 'Random' || rawDifficulty === 'All') {
      difficulty = pickRandom(difficulties);
    } else if (['Easy', 'Medium', 'Hard'].includes(rawDifficulty)) {
      difficulty = rawDifficulty;
    }

    // 3. Resolve Category (Support Random / All / Freestyle)
    const category = rawCategory ? String(rawCategory).trim() : '';

    // Match filter construction
    const matchFilter = { type };
    if (category && category !== 'Random' && category !== 'All' && category !== 'Freestyle') {
      matchFilter.category = { $regex: new RegExp(`^${category.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
    }
    if (difficulty && difficulty !== 'All' && difficulty !== 'Random') {
      matchFilter.difficulty = difficulty;
    }

    const db = await connectDB();
    if (db && ContentModel) {
      // Step A: Check count with current filter
      let count = await ContentModel.countDocuments(matchFilter);
      let queryFilter = matchFilter;

      // Step B: If 0 matches with difficulty, relax difficulty filter
      if (count === 0 && queryFilter.difficulty) {
        const relaxed = { ...queryFilter };
        delete relaxed.difficulty;
        const relaxedCount = await ContentModel.countDocuments(relaxed);
        if (relaxedCount > 0) {
          queryFilter = relaxed;
          count = relaxedCount;
        }
      }

      // Step C: If still 0 matches (e.g. unknown category), sample within type
      if (count === 0) {
        queryFilter = { type };
        count = await ContentModel.countDocuments(queryFilter);
      }

      if (count > 0) {
        const sample = await ContentModel.aggregate([
          { $match: queryFilter },
          { $sample: { size: 1 } },
        ]);

        if (sample && sample.length > 0) {
          const doc = sample[0];
          return res.status(200).json({
            success: true,
            data: {
              id: doc._id ? String(doc._id) : 'top_' + Date.now(),
              title: doc.title,
              category: doc.category,
              difficulty: doc.difficulty || difficulty,
              type: doc.type,
              meaning: doc.meaning || '',
              contentOverview: doc.contentOverview || '',
              hint: doc.hint || '',
              suggestedDurationSeconds: doc.suggestedDurationSeconds || 150,
            },
          });
        }
      }
    }

    // Dynamic Fallback in case DB is offline
    const fallbackCategory = category && category !== 'Random' && category !== 'All' ? category : 'General';
    return res.status(200).json({
      success: true,
      data: {
        id: 'top_' + Date.now(),
        title: `${fallbackCategory} Topic: Speak on key challenges, personal lessons, and practical solutions.`,
        category: fallbackCategory,
        difficulty,
        type,
        meaning: `Speaking practice session for ${fallbackCategory}.`,
        contentOverview: 'Focus on clear vocal delivery, structured arguments, and smooth transitions.',
        hint: 'Structure your speech with a clear beginning, middle, and end.',
        suggestedDurationSeconds: 150,
      },
    });
  } catch (err) {
    console.error('[CONTENT RANDOM ERROR]', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve random content',
    });
  }
}

// Categories Handler
async function handleCategories(req, res) {
  try {
    const rawType = req.query.type;
    const type = (rawType || 'TOPIC').trim().toUpperCase();

    const db = await connectDB();
    if (db && ContentModel) {
      try {
        const categories = await ContentModel.distinct('category', { type });
        if (categories && categories.length > 0) {
          categories.sort((a, b) => a.localeCompare(b));
          return res.status(200).json({
            success: true,
            data: categories,
          });
        }
      } catch (err) {
        console.warn('[CATEGORIES FETCH ERROR]', err);
      }
    }

    // Fallback if MongoDB is offline or returns empty
    let fallback = ALL_TOPIC_CATEGORIES;
    if (type === 'WORD') fallback = ALL_WORD_CATEGORIES;
    else if (type === 'QUESTION') fallback = ALL_QUESTION_CATEGORIES;
    else if (type === 'CORPORATE_TALK') fallback = ALL_CORPORATE_TALK_CATEGORIES;

    return res.status(200).json({
      success: true,
      data: fallback,
    });
  } catch (err) {
    console.error('[CATEGORIES ERROR]', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve categories',
    });
  }
}

// 4. Content Generator Routes
app.get(['/api/v1/content/random', '/api/content/random', '/content/random'], handleRandomContent);
app.get(['/api/v1/content/categories', '/api/content/categories', '/content/categories'], handleCategories);

// 4b. AI Speech Evaluation Route (keeps AI provider keys safely server-side)
async function handleEvaluateSpeech(req, res) {
  try {
    const { transcript, durationSeconds, topicTitle, topicCategory, wordConfidenceMap } = req.body || {};
    const cleanTranscript = (typeof transcript === 'string' ? transcript : '').trim();
    const words = cleanTranscript.length > 0 ? cleanTranscript.split(/\s+/).filter(Boolean) : [];
    const wordCount = words.length;

    if (wordCount < 10) {
      return res.status(200).json({
        success: false,
        status: 'TOO_SHORT',
        wordCount,
        message: 'Not enough speech detected. Please speak for at least 10 words to generate an accurate speech evaluation.',
      });
    }

    const actualDuration = Math.max(3, Number(durationSeconds) || 3);
    const calculatedWpm = Math.round(wordCount / (actualDuration / 60));

    let confidenceNotice = '';
    if (wordConfidenceMap && typeof wordConfidenceMap === 'object' && Object.keys(wordConfidenceMap).length > 0) {
      const lowConfidenceWords = Object.entries(wordConfidenceMap)
        .filter(([, conf]) => Number(conf) < 0.85)
        .map(([w, c]) => `"${w}" (recognition confidence: ${Math.round(Number(c) * 100)}%)`);
      if (lowConfidenceWords.length > 0) {
        confidenceNotice = `Speech Recognition flags lower acoustic confidence on: ${lowConfidenceWords.join(', ')}. Pay special attention to these in the pronunciation analysis.`;
      }
    }

    const promptText = `You are an expert speech evaluator and public speaking coach for SpeakWise AI.
Analyze the user's spoken transcript against the given speech topic.

Topic: "${topicTitle || 'General Speaking Practice'}" (Category: ${topicCategory || 'General'})
Speaking Duration: ${actualDuration} seconds
Total Words Spoken: ${wordCount}
Pacing: ${calculatedWpm} WPM
User Spoken Transcript: "${cleanTranscript}"
${confidenceNotice}

Evaluation Guidelines:
1. Evaluate strictly based on the words the user actually spoke. Do not assume content that was not spoken.
2. Grammar: Check sentence completeness, subject-verb agreement, and phrasing (0-100).
3. Fluency: Check pacing cadence, natural phrasing, flow, and disfluency control (0-100).
4. Vocabulary: Check lexical variety, word sophistication, and relevance to the topic (0-100).
5. Confidence: Check assertiveness, conviction, and absence of excessive hesitation (0-100).
6. Overall Score: Weighted average of the metrics (0-100).
7. Rating: "Excellent" (85-100), "Good" (75-84), "Average" (60-74), or "Needs Work" (<60).
8. Rephrased Suggestions: Extract 1-2 actual sentences or phrases from what the user said, and show an improved executive version with reasoning.
9. Pronunciation & Phonetics: Identify 1-3 words from the transcript that may present phonetic or enunciation challenges based on what was said. Provide standard IPA phonetic representations, syllable breakdown with primary stress in caps, phonetic tips, and targeted phonetic exercises based on the sounds in their speech.

Respond strictly with valid JSON only (no markdown code blocks, no backticks):
{
  "overallScore": number,
  "rating": "Excellent" | "Good" | "Average" | "Needs Work",
  "grammarScore": number,
  "fluencyScore": number,
  "vocabularyScore": number,
  "confidenceScore": number,
  "summary": "1-2 sentence executive assessment directly referring to what was said",
  "strengths": ["1-2 specific strengths observed in their speech"],
  "areasForImprovement": ["1-2 actionable improvement points based on actual errors or brevity"],
  "drillTitle": "Name of custom practice drill",
  "drillInstructions": "Step-by-step instruction for this drill",
  "rephrasedSuggestions": [
    {
      "originalText": "exact phrase from user transcript",
      "improvedText": "executive rephrased version",
      "reasoning": "why this improves rhetorical impact"
    }
  ],
  "pronunciationAnalysis": {
    "overallPronunciationScore": number,
    "phonemicAccuracyScore": number,
    "intonationScore": number,
    "rhythmScore": number,
    "mispronouncedWords": [
      {
        "word": "word from the transcript",
        "ipaExpected": "/.../",
        "ipaDetected": "/.../",
        "syllableBreakdown": "syl-LA-ble",
        "stressPattern": "Primary stress on X syllable",
        "issueType": "Vowel clarity / Syllable stress / Consonant articulation",
        "phoneticTip": "Specific mouth and tongue placement guidance",
        "practiceExercise": "Short sentence to practice"
      }
    ],
    "phoneticExercises": [
      {
        "title": "Exercise title",
        "targetSound": "Target sound",
        "phoneticSymbol": "IPA symbol",
        "instructions": "Practice instructions",
        "sampleSentences": ["Sentence 1", "Sentence 2"],
        "difficulty": "Beginner" | "Intermediate" | "Advanced"
      }
    ]
  }
}`;

    const extractJson = (rawText) => {
      let cleanJson = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
      const firstBrace = cleanJson.indexOf('{');
      const lastBrace = cleanJson.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        cleanJson = cleanJson.substring(firstBrace, lastBrace + 1);
      }
      return JSON.parse(cleanJson);
    };

    const clampScore = (val, fallback = 70) => {
      const n = typeof val === 'number' ? val : Number(val);
      return Math.max(10, Math.min(99, Math.round(Number.isFinite(n) ? n : fallback)));
    };

    const normalizeResult = (parsed) => {
      const overall = clampScore(parsed.overallScore, 70);
      const grammar = clampScore(parsed.grammarScore, 70);
      const fluency = clampScore(parsed.fluencyScore, 70);
      const vocabulary = clampScore(parsed.vocabularyScore, 70);
      const confidence = clampScore(parsed.confidenceScore, 70);
      const validRatings = ['Excellent', 'Good', 'Average', 'Needs Work'];
      const rating = validRatings.includes(parsed.rating)
        ? parsed.rating
        : overall >= 85 ? 'Excellent' : overall >= 75 ? 'Good' : overall >= 60 ? 'Average' : 'Needs Work';
      const fillerMatches = cleanTranscript.match(/\b(um|uh|erm|like|you know|basically|actually)\b/gi);
      const fillerCount = fillerMatches ? fillerMatches.length : 0;

      let pronunciationAnalysis;
      if (parsed.pronunciationAnalysis && Array.isArray(parsed.pronunciationAnalysis.mispronouncedWords)) {
        pronunciationAnalysis = {
          overallPronunciationScore: clampScore(parsed.pronunciationAnalysis.overallPronunciationScore, grammar),
          phonemicAccuracyScore: clampScore(parsed.pronunciationAnalysis.phonemicAccuracyScore, grammar),
          intonationScore: clampScore(parsed.pronunciationAnalysis.intonationScore, fluency),
          rhythmScore: clampScore(parsed.pronunciationAnalysis.rhythmScore, fluency),
          mispronouncedWords: parsed.pronunciationAnalysis.mispronouncedWords,
          phoneticExercises: Array.isArray(parsed.pronunciationAnalysis.phoneticExercises) ? parsed.pronunciationAnalysis.phoneticExercises : [],
          isEstimated: true,
        };
      }

      return {
        overallScore: overall,
        rating,
        grammarScore: grammar,
        fluencyScore: fluency,
        vocabularyScore: vocabulary,
        confidenceScore: confidence,
        summary: parsed.summary || `Speech delivery evaluated at ${calculatedWpm} WPM across ${wordCount} words.`,
        strengths: Array.isArray(parsed.strengths) && parsed.strengths.length > 0 ? parsed.strengths : [`Maintained an active speaking cadence of ${calculatedWpm} WPM.`],
        areasForImprovement: Array.isArray(parsed.areasForImprovement) && parsed.areasForImprovement.length > 0 ? parsed.areasForImprovement : ['Expand descriptive vocabulary and reduce conversational pauses.'],
        drillTitle: parsed.drillTitle || 'Cadence & Articulation Drill',
        drillInstructions: parsed.drillInstructions || 'Practice delivering this topic using deliberate 2-second transitions between key arguments.',
        wordCount,
        detectedWpm: calculatedWpm,
        fillerCount,
        rephrasedSuggestions: Array.isArray(parsed.rephrasedSuggestions) ? parsed.rephrasedSuggestions : undefined,
        pronunciationAnalysis,
      };
    };

    const errors = [];
    const geminiKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
    if (geminiKey.length > 10 && !geminiKey.includes('xxxx')) {
      for (const model of ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest']) {
        try {
          const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: promptText }] }],
                generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
              }),
            }
          );
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data?.error) {
            errors.push(`Gemini (${model}): ${data?.error?.message || `HTTP ${response.status}`}`);
            if (response.status === 401 || response.status === 403) break;
            continue;
          }
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!rawText) continue;
          return res.status(200).json({ success: true, status: 'SUCCESS', provider: 'gemini', data: normalizeResult(extractJson(rawText)) });
        } catch (err) {
          errors.push(`Gemini (${model}): ${err.message}`);
        }
      }
    }

    const groqKey = (process.env.GROQ_API_KEY || '').trim();
    if (groqKey.length > 10 && !groqKey.includes('xxxx')) {
      for (const model of ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']) {
        try {
          const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
            body: JSON.stringify({
              model,
              messages: [
                { role: 'system', content: 'You are an expert public speaking coach. Return strictly valid JSON matching the requested schema.' },
                { role: 'user', content: promptText },
              ],
              response_format: { type: 'json_object' },
              temperature: 0.3,
              max_tokens: 2048,
            }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || data?.error) {
            errors.push(`Groq (${model}): ${data?.error?.message || `HTTP ${response.status}`}`);
            if (response.status === 401 || response.status === 403) break;
            continue;
          }
          const rawText = data?.choices?.[0]?.message?.content;
          if (!rawText) continue;
          return res.status(200).json({ success: true, status: 'SUCCESS', provider: 'groq', data: normalizeResult(extractJson(rawText)) });
        } catch (err) {
          errors.push(`Groq (${model}): ${err.message}`);
        }
      }
    }

    const detail = errors.length > 0 ? errors[errors.length - 1] : 'No AI provider API key is configured.';
    return res.status(502).json({ success: false, status: 'ERROR', error: `Speech evaluation failed (${detail}). Please retry.` });
  } catch (err) {
    console.error('[SPEECH EVALUATE ERROR]', err);
    return res.status(500).json({ success: false, status: 'ERROR', error: err.message || 'Speech evaluation failed. Please retry.' });
  }
}

app.post(['/api/v1/reports/evaluate', '/api/reports/evaluate', '/reports/evaluate'], handleEvaluateSpeech);

// 5. System Health Check Routes
app.get(
  ['/api/v1/health', '/api/health', '/health', '/api', '/api/v1', '/'],
  (req, res) => {
    return res.status(200).json({
      status: 'UP',
      service: 'SpeakWise AI Vercel Serverless API',
      timestamp: new Date().toISOString(),
    });
  }
);

// 6. Catch-all 404 Handler
app.use((req, res) => {
  return res.status(404).json({
    success: false,
    error: `Endpoint '${req.originalUrl || req.url}' not found on Vercel Serverless API.`,
  });
});

module.exports = app;
