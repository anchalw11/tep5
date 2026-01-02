import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { Resend } from 'resend';

const app = express();
const prisma = new PrismaClient();

// Initialize Resend
const resend = new Resend(process.env.RESEND_API_KEY);

// Production CORS configuration
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);

    const allowedOrigins = [
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:5173',
      'https://www.traderedgepro.com',
      'https://traderedgepro.com',
      'https://backend-ox9b.onrender.com',
      'https://node-backend-88pg.onrender.com'
    ];

    if (allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Origin',
    'Accept',
    'X-Client-Info'
  ],
  credentials: true,
  optionsSuccessStatus: 200 // Some legacy browsers (IE11, various SmartTVs) choke on 204
};

app.use(cors(corsOptions));

// Handle preflight requests explicitly
app.options('*', cors(corsOptions));

app.use(express.json());

// Validation schemas
const SignupSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  phone: z.string().optional(),
  company: z.string().optional(),
  country: z.string(),
  fullName: z.string().optional(),
  questionnaire: z.object({
    experience: z.string(),
    goals: z.string(),
    preferences: z.string(),
  }).optional(),
  screenshot: z.string().url().optional().or(z.literal('')),
  riskManagementPlan: z.string().optional(),
});

const StatusUpdateSchema = z.object({
  status: z.enum(['PENDING', 'PROCESSING', 'COMPLETED', 'REJECTED']),
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Database setup endpoint for Render (since shell scripts aren't available)
app.get('/setup-db', async (req, res) => {
  try {
    console.log('Setting up database tables...');

    // Drop existing tables to recreate with correct schema
    try {
      await prisma.$executeRaw`DROP TABLE IF EXISTS "users";`;
      await prisma.$executeRaw`DROP TABLE IF EXISTS "otps";`;
      await prisma.$executeRaw`DROP TABLE IF EXISTS "payments";`;
      console.log('Dropped existing tables');
    } catch (dropError) {
      console.log('No existing tables to drop:', dropError.message);
    }

    // Create User table - match Prisma schema exactly with ALL required columns
    await prisma.$executeRaw`
      CREATE TABLE "users" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "email" TEXT NOT NULL UNIQUE,
        "password_hash" TEXT NOT NULL,
        "first_name" TEXT,
        "last_name" TEXT,
        "full_name" TEXT,
        "phone" TEXT,
        "company" TEXT,
        "country" TEXT,
        "trading_experience" TEXT,
        "trading_goals" TEXT,
        "risk_tolerance" TEXT,
        "preferred_markets" TEXT,
        "trading_style" TEXT,
        "agree_to_marketing" INTEGER NOT NULL DEFAULT 0,
        "questionnaire_data" TEXT,
        "screenshot_url" TEXT,
        "risk_management_plan" TEXT,
        "status" TEXT NOT NULL DEFAULT 'PENDING',
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `;

    // Create OTP table
    await prisma.$executeRaw`
      CREATE TABLE "otps" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "email" TEXT NOT NULL,
        "code" TEXT NOT NULL,
        "expiresAt" DATETIME NOT NULL,
        "used" INTEGER NOT NULL DEFAULT 0,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `;

    // Create Payments table (enhanced)
    await prisma.$executeRaw`
      CREATE TABLE "payments" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "user_id" TEXT NOT NULL,
        "plan_name" TEXT NOT NULL,
        "plan_id" TEXT,
        "original_price" REAL NOT NULL,
        "discount" REAL NOT NULL DEFAULT 0,
        "final_price" REAL NOT NULL,
        "coupon_code" TEXT,
        "payment_method" TEXT NOT NULL,
        "payment_provider" TEXT,
        "transaction_id" TEXT,
        "payment_intent_id" TEXT,
        "charge_id" TEXT,
        "status" TEXT NOT NULL DEFAULT 'pending',
        "currency" TEXT NOT NULL DEFAULT 'USD',
        "tax_amount" REAL DEFAULT 0,
        "processing_fee" REAL DEFAULT 0,
        "failure_reason" TEXT,
        "failure_code" TEXT,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "completed_at" DATETIME
      );
    `;

    // Create Subscriptions table
    await prisma.$executeRaw`
      CREATE TABLE "subscriptions" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "user_id" TEXT NOT NULL,
        "plan_name" TEXT NOT NULL,
        "plan_id" TEXT NOT NULL,
        "plan_type" TEXT NOT NULL,
        "price" REAL NOT NULL,
        "currency" TEXT NOT NULL DEFAULT 'USD',
        "discount_applied" REAL DEFAULT 0,
        "start_date" DATETIME NOT NULL,
        "end_date" DATETIME NOT NULL,
        "duration_days" INTEGER NOT NULL,
        "auto_renew" INTEGER NOT NULL DEFAULT 1,
        "status" TEXT NOT NULL DEFAULT 'active',
        "is_active" INTEGER NOT NULL DEFAULT 1,
        "cancelled_at" DATETIME,
        "suspension_reason" TEXT,
        "last_notified_at" DATETIME,
        "expiry_notified" INTEGER NOT NULL DEFAULT 0,
        "renewal_notified" INTEGER NOT NULL DEFAULT 0,
        "payment_id" TEXT,
        "transaction_id" TEXT,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `;

    // Create Questionnaires table
    await prisma.$executeRaw`
      CREATE TABLE "questionnaires" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "user_id" TEXT NOT NULL UNIQUE,
        "has_account" INTEGER,
        "account_equity" REAL,
        "account_size" REAL,
        "prop_firm" TEXT,
        "account_type" TEXT,
        "account_number" TEXT,
        "account_currency" TEXT,
        "trading_experience" TEXT,
        "risk_tolerance" TEXT,
        "trading_goals" TEXT,
        "preferred_markets" TEXT,
        "trading_style" TEXT,
        "trades_per_day" TEXT,
        "trading_session" TEXT,
        "risk_per_trade" REAL,
        "risk_reward_ratio" REAL,
        "max_daily_loss" REAL,
        "max_total_loss" REAL,
        "profit_target" REAL,
        "forex_assets" TEXT,
        "crypto_assets" TEXT,
        "stocks_assets" TEXT,
        "max_daily_loss_limit" REAL,
        "max_drawdown" REAL,
        "additional_notes" TEXT,
        "risk_management_plan" TEXT,
        "compliance_rules" TEXT,
        "is_completed" INTEGER NOT NULL DEFAULT 0,
        "completed_at" DATETIME,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `;

    // Create Signals table
    await prisma.$executeRaw`
      CREATE TABLE "signals" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "user_id" TEXT NOT NULL,
        "symbol" TEXT NOT NULL,
        "direction" TEXT NOT NULL,
        "entry_price" REAL NOT NULL,
        "stop_loss" REAL,
        "take_profit" REAL,
        "quantity" REAL NOT NULL DEFAULT 1,
        "status" TEXT NOT NULL DEFAULT 'active',
        "signal_type" TEXT NOT NULL,
        "executed_at" DATETIME,
        "execution_price" REAL,
        "executed_quantity" REAL,
        "exit_price" REAL,
        "exit_time" DATETIME,
        "pnl" REAL,
        "outcome" TEXT,
        "notes" TEXT,
        "confidence" REAL,
        "risk_reward_ratio" REAL,
        "timeframe" TEXT,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `;

    // Create Journal Entries table
    await prisma.$executeRaw`
      CREATE TABLE "journal_entries" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "user_id" TEXT NOT NULL,
        "date" DATETIME NOT NULL,
        "symbol" TEXT NOT NULL,
        "direction" TEXT NOT NULL,
        "entry_price" REAL NOT NULL,
        "exit_price" REAL,
        "quantity" REAL NOT NULL,
        "pnl" REAL,
        "outcome" TEXT,
        "notes" TEXT,
        "tags" TEXT,
        "screenshot_url" TEXT,
        "stop_loss" REAL,
        "take_profit" REAL,
        "risk_reward_ratio" REAL,
        "signal_id" TEXT UNIQUE,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `;

    // Create AI Chat Messages table
    await prisma.$executeRaw`
      CREATE TABLE "ai_chat_messages" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "user_id" TEXT NOT NULL,
        "session_id" TEXT NOT NULL,
        "message" TEXT NOT NULL,
        "response" TEXT NOT NULL,
        "message_type" TEXT NOT NULL,
        "context" TEXT,
        "tokens_used" INTEGER,
        "model_used" TEXT,
        "is_error" INTEGER NOT NULL DEFAULT 0,
        "error_message" TEXT,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `;

    // Create Support Messages table
    await prisma.$executeRaw`
      CREATE TABLE "support_messages" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "user_id" TEXT NOT NULL,
        "subject" TEXT NOT NULL,
        "message" TEXT NOT NULL,
        "message_type" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'open',
        "priority" TEXT NOT NULL DEFAULT 'normal',
        "category" TEXT,
        "assigned_to" TEXT,
        "resolved_at" DATETIME,
        "resolution_notes" TEXT,
        "attachments" TEXT,
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `;

    // Create Performance Metrics table
    await prisma.$executeRaw`
      CREATE TABLE "performance_metrics" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "user_id" TEXT NOT NULL,
        "account_size" REAL,
        "account_equity" REAL,
        "account_currency" TEXT,
        "total_pnl" REAL NOT NULL DEFAULT 0,
        "win_rate" REAL,
        "total_trades" INTEGER NOT NULL DEFAULT 0,
        "winning_trades" INTEGER NOT NULL DEFAULT 0,
        "losing_trades" INTEGER NOT NULL DEFAULT 0,
        "average_win" REAL,
        "average_loss" REAL,
        "profit_factor" REAL,
        "max_drawdown" REAL,
        "current_drawdown" REAL,
        "gross_profit" REAL NOT NULL DEFAULT 0,
        "gross_loss" REAL NOT NULL DEFAULT 0,
        "consecutive_wins" INTEGER NOT NULL DEFAULT 0,
        "consecutive_losses" INTEGER NOT NULL DEFAULT 0,
        "prop_firm_name" TEXT,
        "prop_firm_account_type" TEXT,
        "prop_firm_account_number" TEXT,
        "risk_per_trade" REAL,
        "max_daily_loss" REAL,
        "max_total_loss" REAL,
        "period_start" DATETIME NOT NULL,
        "period_end" DATETIME NOT NULL,
        "period_type" TEXT NOT NULL DEFAULT 'daily',
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `;

    // Create Notifications table
    await prisma.$executeRaw`
      CREATE TABLE "notifications" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "user_id" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "message" TEXT NOT NULL,
        "type" TEXT NOT NULL,
        "is_read" INTEGER NOT NULL DEFAULT 0,
        "read_at" DATETIME,
        "data" TEXT,
        "action_url" TEXT,
        "priority" TEXT NOT NULL DEFAULT 'normal',
        "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "expires_at" DATETIME
      );
    `;

    // Create indexes
    await prisma.$executeRaw`CREATE INDEX "User_email_idx" ON "users"("email");`;
    await prisma.$executeRaw`CREATE INDEX "User_status_idx" ON "users"("status");`;
    await prisma.$executeRaw`CREATE INDEX "User_isActive_idx" ON "users"("is_active");`;
    await prisma.$executeRaw`CREATE INDEX "User_emailVerified_idx" ON "users"("email_verified");`;
    await prisma.$executeRaw`CREATE INDEX "User_createdAt_idx" ON "users"("created_at");`;

    await prisma.$executeRaw`CREATE INDEX "Otp_email_idx" ON "otps"("email");`;
    await prisma.$executeRaw`CREATE INDEX "Otp_code_idx" ON "otps"("code");`;
    await prisma.$executeRaw`CREATE INDEX "Otp_expires_at_idx" ON "otps"("expiresAt");`;

    await prisma.$executeRaw`CREATE INDEX "Payment_user_id_idx" ON "payments"("user_id");`;
    await prisma.$executeRaw`CREATE INDEX "Payment_status_idx" ON "payments"("status");`;
    await prisma.$executeRaw`CREATE INDEX "Payment_transaction_id_idx" ON "payments"("transaction_id");`;
    await prisma.$executeRaw`CREATE INDEX "Payment_created_at_idx" ON "payments"("created_at");`;

    await prisma.$executeRaw`CREATE INDEX "Subscription_user_id_idx" ON "subscriptions"("user_id");`;
    await prisma.$executeRaw`CREATE INDEX "Subscription_status_idx" ON "subscriptions"("status");`;
    await prisma.$executeRaw`CREATE INDEX "Subscription_isActive_idx" ON "subscriptions"("is_active");`;
    await prisma.$executeRaw`CREATE INDEX "Subscription_endDate_idx" ON "subscriptions"("end_date");`;
    await prisma.$executeRaw`CREATE INDEX "Subscription_created_at_idx" ON "subscriptions"("created_at");`;

    await prisma.$executeRaw`CREATE INDEX "Questionnaire_user_id_idx" ON "questionnaires"("user_id");`;
    await prisma.$executeRaw`CREATE INDEX "Questionnaire_isCompleted_idx" ON "questionnaires"("is_completed");`;
    await prisma.$executeRaw`CREATE INDEX "Questionnaire_created_at_idx" ON "questionnaires"("created_at");`;

    await prisma.$executeRaw`CREATE INDEX "Signal_user_id_idx" ON "signals"("user_id");`;
    await prisma.$executeRaw`CREATE INDEX "Signal_status_idx" ON "signals"("status");`;
    await prisma.$executeRaw`CREATE INDEX "Signal_symbol_idx" ON "signals"("symbol");`;
    await prisma.$executeRaw`CREATE INDEX "Signal_signal_type_idx" ON "signals"("signal_type");`;
    await prisma.$executeRaw`CREATE INDEX "Signal_created_at_idx" ON "signals"("created_at");`;

    await prisma.$executeRaw`CREATE INDEX "JournalEntry_user_id_idx" ON "journal_entries"("user_id");`;
    await prisma.$executeRaw`CREATE INDEX "JournalEntry_date_idx" ON "journal_entries"("date");`;
    await prisma.$executeRaw`CREATE INDEX "JournalEntry_symbol_idx" ON "journal_entries"("symbol");`;
    await prisma.$executeRaw`CREATE INDEX "JournalEntry_outcome_idx" ON "journal_entries"("outcome");`;
    await prisma.$executeRaw`CREATE INDEX "JournalEntry_created_at_idx" ON "journal_entries"("created_at");`;

    await prisma.$executeRaw`CREATE INDEX "AIChatMessage_user_id_idx" ON "ai_chat_messages"("user_id");`;
    await prisma.$executeRaw`CREATE INDEX "AIChatMessage_session_id_idx" ON "ai_chat_messages"("session_id");`;
    await prisma.$executeRaw`CREATE INDEX "AIChatMessage_message_type_idx" ON "ai_chat_messages"("message_type");`;
    await prisma.$executeRaw`CREATE INDEX "AIChatMessage_created_at_idx" ON "ai_chat_messages"("created_at");`;

    await prisma.$executeRaw`CREATE INDEX "SupportMessage_user_id_idx" ON "support_messages"("user_id");`;
    await prisma.$executeRaw`CREATE INDEX "SupportMessage_status_idx" ON "support_messages"("status");`;
    await prisma.$executeRaw`CREATE INDEX "SupportMessage_priority_idx" ON "support_messages"("priority");`;
    await prisma.$executeRaw`CREATE INDEX "SupportMessage_category_idx" ON "support_messages"("category");`;
    await prisma.$executeRaw`CREATE INDEX "SupportMessage_created_at_idx" ON "support_messages"("created_at");`;

    await prisma.$executeRaw`CREATE INDEX "PerformanceMetric_user_id_idx" ON "performance_metrics"("user_id");`;
    await prisma.$executeRaw`CREATE INDEX "PerformanceMetric_period_start_idx" ON "performance_metrics"("period_start");`;
    await prisma.$executeRaw`CREATE INDEX "PerformanceMetric_period_end_idx" ON "performance_metrics"("period_end");`;
    await prisma.$executeRaw`CREATE INDEX "PerformanceMetric_period_type_idx" ON "performance_metrics"("period_type");`;
    await prisma.$executeRaw`CREATE INDEX "PerformanceMetric_created_at_idx" ON "performance_metrics"("created_at");`;

    await prisma.$executeRaw`CREATE INDEX "Notification_user_id_idx" ON "notifications"("user_id");`;
    await prisma.$executeRaw`CREATE INDEX "Notification_type_idx" ON "notifications"("type");`;
    await prisma.$executeRaw`CREATE INDEX "Notification_isRead_idx" ON "notifications"("is_read");`;
    await prisma.$executeRaw`CREATE INDEX "Notification_created_at_idx" ON "notifications"("created_at");`;

    console.log('Database setup completed successfully');
    res.json({
      success: true,
      message: 'Database tables recreated with correct schema',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Database setup error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Test database connection
app.get('/test-db', async (req, res) => {
  try {
    // Try to query the database
    const result = await prisma.$queryRaw`SELECT 1 as test`;
    // Also check user count
    const userCount = await prisma.$queryRaw`SELECT COUNT(*) as count FROM users`;
    const users = await prisma.$queryRaw`SELECT id, email, fullName, status FROM users LIMIT 5`;
    res.json({
      success: true,
      message: 'Database connection successful',
      result: result,
      userCount: userCount,
      users: users,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Database test error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Debug database tables
app.get('/debug-db', async (req, res) => {
  try {
    // Check table structure
    const tables = await prisma.$queryRaw`SELECT name FROM sqlite_master WHERE type='table'`;
    const usersCount = await prisma.$queryRaw`SELECT COUNT(*) as count FROM users`;
    const usersSample = await prisma.$queryRaw`SELECT id, email, fullName, status, createdAt FROM users LIMIT 3`;

    res.json({
      success: true,
      tables: tables,
      usersCount: usersCount,
      usersSample: usersSample,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Database debug error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Simple test endpoint for users
app.get('/test-users', async (req, res) => {
  try {
    // Direct raw query to check if users table has data
    const rawUsers = await prisma.$queryRaw`SELECT id, email, fullName, status FROM users LIMIT 5`;

    res.json({
      success: true,
      rawUsers: rawUsers,
      count: rawUsers.length,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Test users error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});



// Generate OTP code
function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// Send OTP endpoint
app.post('/api/auth/send-otp', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Email is required'
      });
    }

    // Check if user exists
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() }
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found. Please sign up first.'
      });
    }

    // Mark any existing unused OTPs as used (invalidate previous codes)
    await prisma.otp.updateMany({
      where: {
        email: email.toLowerCase(),
        used: false,
      },
      data: {
        used: true,
      },
    });

    // Generate new OTP
    const otp = generateOTP();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // Save new OTP to database using Prisma client
    await prisma.otp.create({
      data: {
        email: email.toLowerCase(),
        code: otp,
        expiresAt: expiresAt,
        used: false,
      },
    });

    // Send email with Resend using the AuthEmail template
    try {
      const { data, error } = await resend.emails.send({
        from: 'Trading Platform <noreply@traderedgepro.com>',
        to: [email],
        subject: 'Your Trader Edge Pro verification code: ' + otp,
        html: `
          <!DOCTYPE html>
          <html>
            <head></head>
            <body style="background-color: #0a0e27; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 40px 20px;">
              <div style="margin: 0 auto; padding: 0; max-width: 600px;">
                <!-- Logo -->
                <div style="text-align: center; padding: 30px 0 20px;">
                  <div style="background: linear-gradient(135deg, #7c3aed 0%, #3b82f6 100%); width: 60px; height: 60px; border-radius: 14px; display: inline-block; line-height: 60px;">
                    <span style="font-size: 26px; font-weight: bold; color: #ffffff; margin: 0;">TE</span>
                  </div>
                  <div style="color: #64748b; font-size: 12px; letter-spacing: 3px; margin: 15px 0 0;">SECURITY VERIFICATION</div>
                </div>

                <!-- Security Icon -->
                <div style="text-align: center; padding: 20px 0;">
                  <span style="font-size: 50px; margin: 0;">🔐</span>
                </div>

                <!-- Main Heading -->
                <h1 style="color: #ffffff; font-size: 26px; text-align: center; margin: 0 0 15px;">Verify Your Identity</h1>

                <p style="color: #94a3b8; font-size: 15px; text-align: center; line-height: 1.6;">
                  Use the verification code below to complete your sign-in.
                  This code will expire in <strong style="color: #a855f7;">10 minutes</strong>.
                </p>

                <!-- OTP Box -->
                <div style="background: linear-gradient(135deg, rgba(124, 58, 237, 0.15) 0%, rgba(59, 130, 246, 0.15) 100%); border: 2px solid rgba(124, 58, 237, 0.4); border-radius: 16px; padding: 30px; text-align: center; margin: 30px 0;">
                  <div style="color: #64748b; font-size: 12px; letter-spacing: 2px; margin: 0 0 10px;">YOUR VERIFICATION CODE</div>
                  <div style="font-size: 42px; font-weight: bold; letter-spacing: 12px; color: #ffffff; font-family: 'Courier New', monospace; margin: 0;">${otp}</div>
                </div>

                <!-- Security Warning -->
                <div style="background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 12px; padding: 20px; margin-bottom: 20px;">
                  <div style="color: #fca5a5; font-size: 13px; font-weight: 600; margin: 0 0 5px;">⚠️ Security Notice</div>
                  <div style="color: #94a3b8; font-size: 12px; line-height: 1.6; margin: 0;">
                    If you didn't request this code, please ignore this email
                    or contact our support team immediately. Never share this
                    code with anyone.
                  </div>
                </div>

                <!-- Footer -->
                <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 30px; margin-top: 30px; text-align: center;">
                  <div style="color: #64748b; font-size: 12px;">© 2024 Trader Edge Pro. All rights reserved.</div>
                </div>
              </div>
            </body>
          </html>
        `,
      });

      if (error) {
        console.error('Resend error:', error);
        return res.status(500).json({
          success: false,
          message: 'Failed to send email'
        });
      }

      console.log('OTP sent successfully to:', email);
      res.json({
        success: true,
        message: 'OTP sent to your email'
      });

    } catch (emailError) {
      console.error('Email sending error:', emailError);
      res.status(500).json({
        success: false,
        message: 'Failed to send OTP email'
      });
    }

  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Verify OTP endpoint
app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const { email, otpCode } = req.body;

    if (!email || !otpCode) {
      return res.status(400).json({
        success: false,
        message: 'Email and OTP code are required'
      });
    }

    // Find valid OTP using Prisma client
    const otpRecord = await prisma.otp.findFirst({
      where: {
        email: email.toLowerCase(),
        code: otpCode,
        used: false,
        expiresAt: {
          gt: new Date()
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    if (!otpRecord) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired OTP'
      });
    }

    // Mark OTP as used
    await prisma.otp.update({
      where: { id: otpRecord.id },
      data: { used: true }
    });

    // Get user data
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        fullName: true,
        phone: true,
        company: true,
        country: true,
        tradingExperience: true,
        tradingGoals: true,
        riskTolerance: true,
        preferredMarkets: true,
        tradingStyle: true,
        agreeToMarketing: true,
        questionnaireData: true,
        screenshotUrl: true,
        riskManagementPlan: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    res.json({
      success: true,
      message: 'OTP verified successfully',
      user
    });

  } catch (error) {
    console.error('Verify OTP error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// User login endpoint
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ 
        success: false, 
        message: 'Email and password are required' 
      });
    }

    // Find user by email
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() }
    });

    if (!user) {
      return res.status(401).json({ 
        success: false, 
        message: 'Invalid email or password' 
      });
    }

    // Check password
    const isValidPassword = await bcrypt.compare(password, user.passwordHash);
    if (!isValidPassword) {
      return res.status(401).json({ 
        success: false, 
        message: 'Invalid email or password' 
      });
    }

    // Return user data (without password)
    const { password: _, ...userWithoutPassword } = user;
    
    res.json({
      success: true,
      message: 'Login successful',
      user: userWithoutPassword
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Internal server error' 
    });
  }
});

// User registration endpoint
app.post('/api/auth/register', async (req, res) => {
  try {
    const body = req.body;
    
    // Validate input
    const validationResult = SignupSchema.safeParse(body);
    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: validationResult.error.errors
      });
    }

    const data = validationResult.data;

    // Hash password
    const passwordHash = await bcrypt.hash(data.password, 12);

    // Create user with transaction
    const user = await prisma.$transaction(async (tx) => {
      // Check if user exists
      const existing = await tx.user.findUnique({
        where: { email: data.email },
      });

      if (existing) {
        throw new Error('User already exists');
      }

      // Create new user
      return await tx.user.create({
        data: {
          email: data.email,
          passwordHash,
          firstName: data.firstName,
          lastName: data.lastName,
          fullName: data.fullName || `${data.firstName || ''} ${data.lastName || ''}`.trim(),
          phone: data.phone,
          company: data.company,
          country: data.country,
          tradingExperience: data.tradingExperience,
          tradingGoals: data.tradingGoals,
          riskTolerance: data.riskTolerance,
          preferredMarkets: data.preferredMarkets,
          tradingStyle: data.tradingStyle,
          agreeToMarketing: data.agreeToMarketing || false,
          questionnaireData: data.questionnaire ? JSON.stringify(data.questionnaire) : null,
          screenshotUrl: data.screenshot,
          riskManagementPlan: data.riskManagementPlan,
          status: 'PENDING',
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          fullName: true,
          phone: true,
          company: true,
          country: true,
          tradingExperience: true,
          tradingGoals: true,
          riskTolerance: true,
          preferredMarkets: true,
          tradingStyle: true,
          agreeToMarketing: true,
          createdAt: true,
        },
      });
    });

    // Send welcome email after successful registration
    try {
      const { data: emailData, error } = await resend.emails.send({
        from: 'Trading Platform <noreply@traderedgepro.com>',
        to: [data.email],
        subject: 'Welcome to Trader Edge Pro!',
        html: `
          <!DOCTYPE html>
          <html>
            <head></head>
            <body style="background-color: #0a0e27; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 40px 20px;">
              <div style="margin: 0 auto; padding: 0; max-width: 600px;">
                <!-- Logo -->
                <div style="text-align: center; padding: 30px 0 20px;">
                  <div style="background: linear-gradient(135deg, #7c3aed 0%, #3b82f6 100%); width: 60px; height: 60px; border-radius: 14px; display: inline-block; line-height: 60px;">
                    <span style="font-size: 26px; font-weight: bold; color: #ffffff; margin: 0;">TE</span>
                  </div>
                  <div style="color: #64748b; font-size: 12px; letter-spacing: 3px; margin: 15px 0 0;">WELCOME</div>
                </div>

                <!-- Welcome Icon -->
                <div style="text-align: center; padding: 20px 0;">
                  <span style="font-size: 50px; margin: 0;">🎉</span>
                </div>

                <!-- Main Heading -->
                <h1 style="color: #ffffff; font-size: 26px; text-align: center; margin: 0 0 15px;">Welcome to Trader Edge Pro!</h1>

                <p style="color: #94a3b8; font-size: 15px; text-align: center; line-height: 1.6;">
                  Thank you for registering! We're excited to have you join our community
                  of successful traders. Your account has been created successfully.
                </p>

                <!-- Success Box -->
                <div style="background: linear-gradient(135deg, rgba(34, 197, 94, 0.15) 0%, rgba(59, 130, 246, 0.15) 100%); border: 2px solid rgba(34, 197, 94, 0.4); border-radius: 16px; padding: 30px; text-align: center; margin: 30px 0;">
                  <div style="color: #22c55e; font-size: 18px; font-weight: bold; margin: 0 0 10px;">✅ ACCOUNT CREATED</div>
                  <div style="color: #ffffff; font-size: 14px; margin: 0;">Welcome aboard, ${data.firstName || data.fullName || 'Trader'}!</div>
                </div>

                <!-- What's Next -->
                <div style="background: rgba(124, 58, 237, 0.1); border: 1px solid rgba(124, 58, 237, 0.3); border-radius: 12px; padding: 20px; margin-bottom: 20px;">
                  <div style="color: #a855f7; font-size: 13px; font-weight: 600; margin: 0 0 10px;">🚀 What's Next?</div>
                  <ul style="color: #94a3b8; font-size: 12px; line-height: 1.6; margin: 0; padding-left: 20px;">
                    <li>Complete your payment to unlock premium features</li>
                    <li>Fill out your trading questionnaire</li>
                    <li>Access your personalized dashboard</li>
                    <li>Start receiving trading signals</li>
                  </ul>
                </div>

                <!-- Login Button -->
                <div style="text-align: center; margin: 30px 0;">
                  <a href="https://www.traderedgepro.com/login"
                     style="background: linear-gradient(135deg, #7c3aed 0%, #3b82f6 100%); color: #ffffff; padding: 15px 30px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                    🚀 Continue to Payment
                  </a>
                </div>

                <!-- Footer -->
                <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 30px; margin-top: 30px; text-align: center;">
                  <div style="color: #64748b; font-size: 12px;">© 2024 Trader Edge Pro. All rights reserved.</div>
                  <div style="color: #64748b; font-size: 10px; margin-top: 10px;">
                    Need help? Contact us at traderredgepro@gmail.com
                  </div>
                </div>
              </div>
            </body>
          </html>
        `,
      });

      if (error) {
        console.error('Welcome email error:', error);
        // Don't fail registration if email fails, but log it
      } else {
        console.log('Welcome email sent successfully to:', data.email);
      }

    } catch (emailError) {
      console.error('Email sending error during registration:', emailError);
      // Don't fail registration if email fails
    }

    res.json({
      success: true,
      user,
      message: 'Registration successful. Welcome to Trader Edge Pro!',
    });

  } catch (error) {
    console.error('Registration error:', error);
    
    if (error.code === 'P2002') {
      return res.status(409).json({
        success: false,
        error: 'Email already registered'
      });
    }

    if (error.message === 'User already exists') {
      return res.status(409).json({
        success: false,
        error: 'User already exists'
      });
    }

    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// Fetch users endpoint
app.get('/api/users', async (req, res) => {
  try {
    const { status, limit = 50 } = req.query;
    
    const where = status ?
      { status: status } :
      {}; // Show all users if no status filter

    const users = await prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: parseInt(limit),
      select: {
        id: true,
        email: true,
        fullName: true,
        questionnaireData: true,
        screenshotUrl: true,
        riskManagementPlan: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.json({
      success: true,
      users,
      count: users.length,
    });

  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch users'
    });
  }
});

// Update user status endpoint
app.patch('/api/users/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body;
    
    const validationResult = StatusUpdateSchema.safeParse(body);
    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        error: 'Invalid status value'
      });
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: { 
        status: validationResult.data.status,
        updatedAt: new Date(),
      },
      select: {
        id: true,
        status: true,
        updatedAt: true,
      },
    });

    res.json({
      success: true,
      user: updatedUser,
    });

  } catch (error) {
    console.error('Error updating user status:', error);
    
    if (error.code === 'P2025') {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    res.status(500).json({
      success: false,
      error: 'Failed to update status'
    });
  }
});

// Payment completion endpoint
app.post('/api/payment/complete', async (req, res) => {
  try {
    const { email, paymentId, planData } = req.body;

    if (!email || !paymentId) {
      return res.status(400).json({
        success: false,
        error: 'Email and payment ID are required'
      });
    }

    // Find user by email
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() }
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    // Update user status to COMPLETED
    await prisma.user.update({
      where: { id: user.id },
      data: {
        status: 'COMPLETED',
        updatedAt: new Date()
      }
    });

    // Send welcome email after successful payment
    try {
      const { data, error } = await resend.emails.send({
        from: 'Trading Platform <noreply@traderedgepro.com>',
        to: [email],
        subject: 'Welcome to Trader Edge Pro - Your Account is Ready!',
        html: `
          <!DOCTYPE html>
          <html>
            <head></head>
            <body style="background-color: #0a0e27; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 40px 20px;">
              <div style="margin: 0 auto; padding: 0; max-width: 600px;">
                <!-- Logo -->
                <div style="text-align: center; padding: 30px 0 20px;">
                  <div style="background: linear-gradient(135deg, #7c3aed 0%, #3b82f6 100%); width: 60px; height: 60px; border-radius: 14px; display: inline-block; line-height: 60px;">
                    <span style="font-size: 26px; font-weight: bold; color: #ffffff; margin: 0;">TE</span>
                  </div>
                  <div style="color: #64748b; font-size: 12px; letter-spacing: 3px; margin: 15px 0 0;">WELCOME</div>
                </div>

                <!-- Welcome Icon -->
                <div style="text-align: center; padding: 20px 0;">
                  <span style="font-size: 50px; margin: 0;">🎉</span>
                </div>

                <!-- Main Heading -->
                <h1 style="color: #ffffff; font-size: 26px; text-align: center; margin: 0 0 15px;">Welcome to Trader Edge Pro!</h1>

                <p style="color: #94a3b8; font-size: 15px; text-align: center; line-height: 1.6;">
                  Congratulations! Your payment has been processed successfully.
                  Your account is now fully activated and ready to use.
                </p>

                <!-- Success Box -->
                <div style="background: linear-gradient(135deg, rgba(34, 197, 94, 0.15) 0%, rgba(59, 130, 246, 0.15) 100%); border: 2px solid rgba(34, 197, 94, 0.4); border-radius: 16px; padding: 30px; text-align: center; margin: 30px 0;">
                  <div style="color: #22c55e; font-size: 18px; font-weight: bold; margin: 0 0 10px;">✅ PAYMENT CONFIRMED</div>
                  <div style="color: #ffffff; font-size: 14px; margin: 0;">Payment ID: ${paymentId}</div>
                  <div style="color: #94a3b8; font-size: 12px; margin: 10px 0 0;">Plan: ${planData?.name || 'Premium'}</div>
                </div>

                <!-- What's Next -->
                <div style="background: rgba(124, 58, 237, 0.1); border: 1px solid rgba(124, 58, 237, 0.3); border-radius: 12px; padding: 20px; margin-bottom: 20px;">
                  <div style="color: #a855f7; font-size: 13px; font-weight: 600; margin: 0 0 10px;">🚀 What's Next?</div>
                  <ul style="color: #94a3b8; font-size: 12px; line-height: 1.6; margin: 0; padding-left: 20px;">
                    <li>Complete your trading questionnaire</li>
                    <li>Access your personalized dashboard</li>
                    <li>Start receiving trading signals</li>
                    <li>Join our community forum</li>
                  </ul>
                </div>

                <!-- Login Button -->
                <div style="text-align: center; margin: 30px 0;">
                  <a href="https://www.traderedgepro.com/login"
                     style="background: linear-gradient(135deg, #7c3aed 0%, #3b82f6 100%); color: #ffffff; padding: 15px 30px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                    🚀 Access Your Dashboard
                  </a>
                </div>

                <!-- Footer -->
                <div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 30px; margin-top: 30px; text-align: center;">
                  <div style="color: #64748b; font-size: 12px;">© 2024 Trader Edge Pro. All rights reserved.</div>
                  <div style="color: #64748b; font-size: 10px; margin-top: 10px;">
                    Need help? Contact us at traderredgepro@gmail.com
                  </div>
                </div>
              </div>
            </body>
          </html>
        `,
      });

      if (error) {
        console.error('Welcome email error:', error);
      } else {
        console.log('Welcome email sent successfully to:', email);
      }
    } catch (emailError) {
      console.error('Welcome email sending error:', emailError);
    }

    res.json({
      success: true,
      message: 'Payment completed successfully',
      user: {
        id: user.id,
        email: user.email,
        status: 'COMPLETED'
      }
    });

  } catch (error) {
    console.error('Payment completion error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to complete payment'
    });
  }
});

// Get user by ID endpoint
app.get('/api/users/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        fullName: true,
        questionnaireData: true,
        screenshotUrl: true,
        riskManagementPlan: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    res.json({
      success: true,
      user
    });

  } catch (error) {
    console.error('Error fetching user:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch user'
    });
  }
});

// ===== ADMIN ENDPOINTS =====

// Admin Dashboard - Main stats
app.get('/admin', async (req, res) => {
  try {
    // Get comprehensive stats
    const userCount = await prisma.user.count();
    const completedUsers = await prisma.user.count({ where: { status: 'COMPLETED' } });
    const pendingUsers = await prisma.user.count({ where: { status: 'PENDING' } });
    const activeUsers = await prisma.user.count({ where: { isActive: true } });

    const paymentCount = await prisma.payment.count();
    const completedPayments = await prisma.payment.count({ where: { status: 'completed' } });

    const signalCount = await prisma.signal.count();
    const questionnaireCount = await prisma.questionnaire.count({ where: { isCompleted: true } });

    // Recent users
    const recentUsers = await prisma.user.findMany({
      take: 10,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        createdAt: true,
      },
    });

    // Recent payments
    const recentPayments = await prisma.payment.findMany({
      take: 10,
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: { email: true, fullName: true }
        }
      },
    });

    res.json({
      success: true,
      stats: {
        users: {
          total: userCount,
          completed: completedUsers,
          pending: pendingUsers,
          active: activeUsers,
        },
        payments: {
          total: paymentCount,
          completed: completedPayments,
        },
        signals: signalCount,
        questionnaires: questionnaireCount,
      },
      recentUsers,
      recentPayments,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Admin dashboard error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Admin - List all users with pagination and filters
app.get('/admin/users', async (req, res) => {
  try {
    const {
      page = 1,
      limit = 50,
      status,
      email,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Build where clause
    const where = {};
    if (status) where.status = status;
    if (email) where.email = { contains: email, mode: 'insensitive' };

    // Get users with pagination
    const users = await prisma.user.findMany({
      where,
      skip,
      take: parseInt(limit),
      orderBy: { [sortBy]: sortOrder },
      select: {
        id: true,
        email: true,
        fullName: true,
        firstName: true,
        lastName: true,
        phone: true,
        company: true,
        country: true,
        status: true,
        isActive: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            payments: true,
            signals: true,
            journalEntries: true,
          }
        }
      },
    });

    // Get total count for pagination
    const totalCount = await prisma.user.count({ where });

    res.json({
      success: true,
      users,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: totalCount,
        pages: Math.ceil(totalCount / parseInt(limit)),
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Admin users error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Admin - Get specific user details
app.get('/admin/user/:identifier', async (req, res) => {
  try {
    const { identifier } = req.params;

    // Find user by ID or email
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { id: identifier },
          { email: identifier }
        ]
      },
      include: {
        payments: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        subscriptions: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        questionnaire: true,
        signals: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        journalEntries: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        aiChatMessages: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        supportMessages: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        performanceMetrics: {
          orderBy: { createdAt: 'desc' },
          take: 3,
        },
        notifications: {
          where: { isRead: false },
          orderBy: { createdAt: 'desc' },
        },
        _count: {
          select: {
            payments: true,
            signals: true,
            journalEntries: true,
            aiChatMessages: true,
            supportMessages: true,
            notifications: true,
          }
        }
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found',
      });
    }

    res.json({
      success: true,
      user,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Admin user details error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Admin - Search users
app.get('/admin/search', async (req, res) => {
  try {
    const { q, type = 'users', limit = 20 } = req.query;

    if (!q || q.length < 2) {
      return res.status(400).json({
        success: false,
        error: 'Search query must be at least 2 characters',
      });
    }

    let results = [];

    if (type === 'users' || type === 'all') {
      const users = await prisma.user.findMany({
        where: {
          OR: [
            { email: { contains: q, mode: 'insensitive' } },
            { fullName: { contains: q, mode: 'insensitive' } },
            { firstName: { contains: q, mode: 'insensitive' } },
            { lastName: { contains: q, mode: 'insensitive' } },
          ]
        },
        take: parseInt(limit),
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          createdAt: true,
        },
      });
      results.push({ type: 'users', data: users });
    }

    if (type === 'payments' || type === 'all') {
      const payments = await prisma.payment.findMany({
        where: {
          OR: [
            { transactionId: { contains: q } },
            { user: { email: { contains: q, mode: 'insensitive' } } }
          ]
        },
        take: parseInt(limit),
        include: {
          user: { select: { email: true, fullName: true } }
        },
      });
      results.push({ type: 'payments', data: payments });
    }

    res.json({
      success: true,
      query: q,
      results,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Admin search error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Admin - Export data
app.get('/admin/export/:type', async (req, res) => {
  try {
    const { type } = req.params;
    const { format = 'json' } = req.query;

    let data = [];
    let filename = `${type}_export_${new Date().toISOString().split('T')[0]}`;

    switch (type) {
      case 'users':
        data = await prisma.user.findMany({
          select: {
            id: true,
            email: true,
            fullName: true,
            firstName: true,
            lastName: true,
            phone: true,
            company: true,
            country: true,
            status: true,
            createdAt: true,
            updatedAt: true,
          },
        });
        break;

      case 'payments':
        data = await prisma.payment.findMany({
          include: {
            user: { select: { email: true, fullName: true } }
          },
        });
        break;

      case 'questionnaires':
        data = await prisma.questionnaire.findMany({
          include: {
            user: { select: { email: true, fullName: true } }
          },
        });
        break;

      default:
        return res.status(400).json({
          success: false,
          error: 'Invalid export type. Use: users, payments, questionnaires',
        });
    }

    if (format === 'csv') {
      // Simple CSV conversion (for basic data)
      const csv = convertToCSV(data);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
      res.send(csv);
    } else {
      // JSON export
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.json"`);
      res.json({ data, count: data.length, exportedAt: new Date().toISOString() });
    }

  } catch (error) {
    console.error('Admin export error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Simple CSV conversion helper
function convertToCSV(data) {
  if (!data || data.length === 0) return '';

  const headers = Object.keys(data[0]).join(',');
  const rows = data.map(row =>
    Object.values(row).map(value =>
      typeof value === 'object' ? JSON.stringify(value) : String(value)
    ).join(',')
  );

  return [headers, ...rows].join('\n');
}

// Bulk data endpoint for futures data (production fallback)
app.post('/api/bulk', async (req, res) => {
  try {
    const { symbols, timeframe } = req.body;

    if (!symbols || !Array.isArray(symbols)) {
      return res.status(400).json({
        success: false,
        error: 'Symbols array is required'
      });
    }

    // Generate mock futures data for production fallback
    const mockData = symbols.map(symbol => ({
      symbol,
      name: symbol,
      price: Math.random() * 1000 + 100,
      change: (Math.random() - 0.5) * 20,
      changePercent: (Math.random() - 0.5) * 5,
      volume: Math.floor(Math.random() * 1000000),
      marketState: 'REGULAR',
      category: 'futures',
      timestamp: new Date().toISOString(),
      previousClose: Math.random() * 1000 + 100
    }));

    res.json({
      success: true,
      data: mockData,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Error fetching bulk data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch bulk data'
    });
  }
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('Unhandled error:', error);
  res.status(500).json({
    success: false,
    error: 'Internal server error'
  });
});

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`Backend server running on port ${PORT} - updated`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`Database setup: http://localhost:${PORT}/setup-db`);
  console.log(`Database test: http://localhost:${PORT}/test-db`);
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('Shutting down gracefully...');
  await prisma.$disconnect();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('Shutting down gracefully...');
  await prisma.$disconnect();
  process.exit(0);
});
