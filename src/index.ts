import 'dotenv/config'; // MUST BE FIRST LINE
import cookieParser from 'cookie-parser';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import authRoutes           from './routes/auth.routes';
import vendorRoutes         from './routes/vendor.routes';
import adminRoutes          from './routes/admin.routes';
import projectRoutes        from './routes/projects.routes';
import aiRoutes             from './routes/ai.routes';
import orderRoutes          from './routes/orders.routes';
import marketplaceRoutes    from './routes/marketplace.routes';
import cartRoutes           from './routes/cart.routes';
import onboardingRoutes     from './routes/onboarding.routes';
import profileRoutes        from './routes/profile.routes';
import sharedRoutes         from './routes/shared.routes';
import notificationRoutes   from './routes/notifications.routes';
import supportRoutes        from './routes/support.routes';
import termsRoutes          from './routes/terms.routes';
import searchRoutes         from './routes/search.routes';
import favouriteRoutes      from './routes/favourites.routes';
import renderRoutes         from './routes/render.routes';
import tourRoutes           from './routes/tour.routes';
import factoryRoutes        from './routes/factory.routes';
import { sweepDocumentReminders } from './controllers/vendorSettings.controller';
import { sweepOverdueReviews } from './services/reviewAlerts';
import { errorHandler }     from './middleware/errorHandler';
import { startModelWorker } from './services/model3d';
import { stripeWebhookHandler, moyasarWebhookHandler } from './controllers/orders.controller';

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3001;

// Security
app.use(helmet());
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 1000 }));

// Middleware & CORS
const allowedOrigins = process.env.FRONTEND_URL
  ? process.env.FRONTEND_URL.split(',').map(url => url.trim())
  : [];
app.use(cors({ origin: allowedOrigins, credentials: true }));

// Dedicated Stripe Webhook mounted BEFORE express.json() with raw body parser
app.post('/orders/webhook', express.raw({ type: 'application/json' }), stripeWebhookHandler);

app.use(express.json({ limit: '12mb' }));
app.use(cookieParser());

// Moyasar webhooks: JSON, authenticated by the secret token in the body
app.post('/payments/moyasar/webhook', moyasarWebhookHandler);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', project: 'nooi-backend' });
});

// Routes
app.use('/auth',           authRoutes);
app.use('/vendor',         vendorRoutes);
app.use('/admin',          adminRoutes);
app.use('/projects',       projectRoutes);
app.use('/ai',             aiRoutes);
app.use('/orders',         orderRoutes);
app.use('/marketplace',    marketplaceRoutes);
app.use('/cart',           cartRoutes);
app.use('/onboarding',     onboardingRoutes);
app.use('/profile',        profileRoutes);
app.use('/shared',         sharedRoutes);
app.use('/notifications',  notificationRoutes);
app.use('/support',        supportRoutes);
app.use('/terms',          termsRoutes);
app.use('/search',         searchRoutes);
app.use('/favourites',     favouriteRoutes);
app.use('/renders',        renderRoutes);
app.use('/tours',          tourRoutes);
app.use('/factory',        factoryRoutes);

// Error handler
app.use(errorHandler);

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`Nooi backend running on port ${PORT}`);
  });
  startModelWorker();
  // Vendor document expiry reminders (30 days ahead, and on expiry): twice a day.
  const sweep = () => sweepDocumentReminders().catch(err => console.error('[documents] reminder sweep failed', err?.message || err));
  setTimeout(sweep, 60_000);
  setInterval(sweep, 12 * 60 * 60 * 1000).unref();
  // listings waiting longer than the review time vendors are told (D3)
  const reviews = () => sweepOverdueReviews().catch(err => console.error('[listings] overdue review sweep failed', err?.message || err));
  setTimeout(reviews, 90_000);
  setInterval(reviews, 3 * 60 * 60 * 1000).unref();
}

export default app;
