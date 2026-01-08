/**
 * GHL Marketplace App - Cardnet Dominicana Payment Integration
 *
 * This app provides a native payment integration between GoHighLevel and Cardnet Dominicana
 * with full support for:
 * - One-time payments
 * - Recurring payments (subscriptions)
 * - Card on file (saved payment methods)
 * - 3DS authentication (mandatory for transactions > $100 USD)
 * - Refunds
 */

import express, { Express, Request, Response, NextFunction } from "express";
import dotenv from "dotenv";
import { GHL } from "./ghl";
import { Cardnet, PaymentRequest, RefundRequest } from "./cardnet";
import { CardnetTransactionStatus } from "./cardnet-model";
import { json, urlencoded } from "body-parser";
import path from "path";

const staticPath = __dirname + "/ui/dist/";

dotenv.config();
const app: Express = express();

// Middleware
app.use(json({ type: 'application/json' }));
app.use(urlencoded({ extended: true }));
app.use(express.static(staticPath));

// Initialize services
const ghl = new GHL();
const cardnet = new Cardnet();

const port = process.env.PORT || 3000;
const APP_BASE_URL = process.env.APP_BASE_URL || `http://localhost:${port}`;

// ============================================================================
// CORS & Security Middleware
// ============================================================================

app.use((req: Request, res: Response, next: NextFunction) => {
  // Allow GHL iframe embedding
  res.setHeader('X-Frame-Options', 'ALLOWALL');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://*.gohighlevel.com https://*.leadconnectorhq.com");
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');

  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// ============================================================================
// GHL OAuth Endpoints
// ============================================================================

/**
 * OAuth Authorization Handler
 * Handles the OAuth callback from GoHighLevel
 */
app.get("/authorize-handler", async (req: Request, res: Response) => {
  const { code } = req.query;
  try {
    await ghl.authorizationHandler(code as string);
    console.log('[OAuth] Authorization successful');
    res.redirect("https://app.gohighlevel.com/");
  } catch (error: any) {
    console.error('[OAuth] Authorization error:', error.message);
    res.status(500).send('Authorization failed');
  }
});

/**
 * SSO Decryption Endpoint
 * Decrypts SSO data from GHL iframe
 */
app.post("/decrypt-sso", async (req: Request, res: Response) => {
  const { key } = req.body || {};
  if (!key) {
    return res.status(400).send("Please send valid key");
  }
  try {
    const data = ghl.decryptSSOData(key);
    res.send(data);
  } catch (error) {
    res.status(400).send("Invalid Key");
    console.error('[SSO] Decryption error:', error);
  }
});

// ============================================================================
// GHL Custom Payment Provider - Query URL Endpoints
// These endpoints are called by GHL for payment operations
// ============================================================================

/**
 * Query URL Handler
 * Main endpoint that GHL calls for all payment-related operations
 * This is the queryUrl that you configure in the GHL marketplace app
 */
app.post("/api/payments/query", async (req: Request, res: Response) => {
  const { type, apiKey, locationId, contactId, ...params } = req.body;

  console.log(`[QueryURL] Received request type: ${type} for location: ${locationId}`);

  // Validate API key
  const config = cardnet.getConfiguration(locationId);
  if (config && apiKey !== config.apiKey) {
    console.warn(`[QueryURL] Invalid API key for location: ${locationId}`);
    return res.status(401).json({ error: 'Invalid API key' });
  }

  try {
    switch (type) {
      // ========== Verification ==========
      case 'verify': {
        const { transactionId, chargeId } = params;
        const txnId = transactionId || chargeId;

        if (!txnId) {
          return res.json({ verified: false, message: 'No transaction ID provided' });
        }

        const verification = await cardnet.verifyTransaction(txnId, locationId);
        const isSuccess = verification.responseCode === '00';

        return res.json({
          verified: isSuccess,
          chargeId: txnId,
          amount: verification.amount,
          currency: 'DOP',
          status: isSuccess ? 'succeeded' : 'failed',
          message: verification.responseMessage,
          card: {
            last4: verification.cardLastFour,
            brand: verification.cardBrand
          }
        });
      }

      // ========== List Payment Methods ==========
      case 'list_payment_methods': {
        const paymentMethods = cardnet.listPaymentMethods(contactId, locationId);

        return res.json({
          paymentMethods: paymentMethods.map(pm => ({
            id: pm.id,
            card: {
              last4: pm.cardLastFour,
              brand: pm.cardBrand,
              exp_month: pm.expiryMonth,
              exp_year: pm.expiryYear
            },
            billing_details: {
              name: pm.cardholderName
            },
            is_default: pm.isDefault,
            created: pm.createdAt.getTime()
          }))
        });
      }

      // ========== Charge Payment Method (Off-Session) ==========
      case 'charge_payment_method': {
        const { paymentMethodId, amount, currency, orderId } = params;

        if (!paymentMethodId || !amount) {
          return res.status(400).json({ error: 'paymentMethodId and amount are required' });
        }

        const chargeResult = await cardnet.chargePaymentMethod(
          paymentMethodId,
          amount,
          currency || 'DOP',
          orderId
        );

        return res.json({
          success: chargeResult.responseCode === '00',
          chargeId: chargeResult.transactionId,
          amount: chargeResult.amount,
          status: chargeResult.responseCode === '00' ? 'succeeded' : 'failed',
          message: chargeResult.responseMessage
        });
      }

      // ========== Delete Payment Method ==========
      case 'delete_payment_method': {
        const { paymentMethodId } = params;

        if (!paymentMethodId) {
          return res.status(400).json({ error: 'paymentMethodId is required' });
        }

        const deleted = cardnet.deletePaymentMethod(paymentMethodId);
        return res.json({ success: deleted });
      }

      // ========== Process Refund ==========
      case 'refund': {
        const { transactionId, chargeId, amount, reason } = params;
        const txnId = transactionId || chargeId;

        if (!txnId) {
          return res.status(400).json({ error: 'transactionId or chargeId is required' });
        }

        const refundResult = await cardnet.processRefund({
          locationId,
          transactionId: txnId,
          amount,
          reason
        } as RefundRequest);

        return res.json({
          success: refundResult.success,
          refundId: refundResult.refundId,
          message: refundResult.message
        });
      }

      // ========== Create Subscription ==========
      case 'create_subscription': {
        const { paymentMethodId, amount, currency, interval, intervalCount } = params;

        if (!paymentMethodId || !amount) {
          return res.status(400).json({ error: 'paymentMethodId and amount are required' });
        }

        const subscription = cardnet.createSubscription(
          contactId,
          locationId,
          paymentMethodId,
          amount,
          currency || 'DOP',
          interval || 'month',
          intervalCount || 1
        );

        return res.json({
          success: true,
          subscriptionId: subscription.id,
          status: subscription.status,
          nextBillingDate: subscription.nextBillingDate.toISOString()
        });
      }

      // ========== Cancel Subscription ==========
      case 'cancel_subscription': {
        const { subscriptionId } = params;

        if (!subscriptionId) {
          return res.status(400).json({ error: 'subscriptionId is required' });
        }

        const cancelled = cardnet.cancelSubscription(subscriptionId);
        return res.json({ success: cancelled });
      }

      // ========== Get Subscription ==========
      case 'get_subscription': {
        const { subscriptionId } = params;

        if (!subscriptionId) {
          return res.status(400).json({ error: 'subscriptionId is required' });
        }

        const subscription = cardnet.getSubscription(subscriptionId);
        if (!subscription) {
          return res.status(404).json({ error: 'Subscription not found' });
        }

        return res.json({
          id: subscription.id,
          status: subscription.status,
          amount: subscription.amount,
          currency: subscription.currency,
          interval: subscription.interval,
          intervalCount: subscription.intervalCount,
          nextBillingDate: subscription.nextBillingDate.toISOString()
        });
      }

      // ========== List Subscriptions ==========
      case 'list_subscriptions': {
        const subscriptions = cardnet.listSubscriptions(contactId, locationId);

        return res.json({
          subscriptions: subscriptions.map(sub => ({
            id: sub.id,
            status: sub.status,
            amount: sub.amount,
            currency: sub.currency,
            interval: sub.interval,
            intervalCount: sub.intervalCount,
            nextBillingDate: sub.nextBillingDate.toISOString()
          }))
        });
      }

      default:
        console.warn(`[QueryURL] Unknown request type: ${type}`);
        return res.status(400).json({ error: `Unknown request type: ${type}` });
    }
  } catch (error: any) {
    console.error(`[QueryURL] Error processing ${type}:`, error.message);
    return res.status(500).json({ error: error.message });
  }
});

// ============================================================================
// Payment Checkout Page (paymentsUrl)
// This page is loaded in an iframe by GHL for customer-facing payments
// ============================================================================

/**
 * Checkout page - serves the payment form HTML
 */
app.get("/checkout", (req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'checkout.html'));
});

/**
 * Initialize payment session from checkout iframe
 */
app.post("/api/payments/initialize", async (req: Request, res: Response) => {
  const {
    locationId,
    contactId,
    amount,
    currency,
    orderId,
    email,
    phone,
    billingAddress,
    saveCard
  } = req.body;

  if (!locationId || !amount) {
    return res.status(400).json({ error: 'locationId and amount are required' });
  }

  try {
    // Check if Cardnet is configured for this location
    if (!cardnet.isConfigured(locationId)) {
      return res.status(400).json({
        error: 'Cardnet no está configurado para esta ubicación. Por favor configure las credenciales primero.'
      });
    }

    // Create payment session
    const session = await cardnet.createPaymentSession({
      locationId,
      contactId,
      amount,
      currency: currency || 'DOP',
      orderId,
      email,
      phone,
      billingAddress,
      returnUrl: `${APP_BASE_URL}/api/payments/callback`,
      cancelUrl: `${APP_BASE_URL}/api/payments/cancel`
    } as PaymentRequest);

    // Check if 3DS is required
    const requires3DS = cardnet.shouldEnforce3DS(locationId, amount, currency || 'DOP');

    return res.json({
      success: true,
      sessionId: session.sessionId,
      redirectUrl: session.redirectUrl,
      transactionId: session.sessionId,
      requires3DS,
      message: requires3DS
        ? 'Esta transacción requiere autenticación 3D Secure por seguridad'
        : 'Sesión de pago creada'
    });
  } catch (error: any) {
    console.error('[Initialize] Error:', error.message);
    return res.status(500).json({ error: error.message });
  }
});

/**
 * Payment callback from Cardnet
 */
app.get("/api/payments/callback", async (req: Request, res: Response) => {
  const params = req.query as Record<string, string>;
  console.log('[Callback] Received payment callback:', params);

  try {
    const result = cardnet.processCallback(params);

    // Return HTML that notifies the parent iframe
    const isSuccess = result.status === CardnetTransactionStatus.APPROVED;
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>${isSuccess ? 'Pago Exitoso' : 'Pago Fallido'}</title>
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            display: flex;
            justify-content: center;
            align-items: center;
            height: 100vh;
            margin: 0;
            background: ${isSuccess ? '#f0fdf4' : '#fef2f2'};
          }
          .container {
            text-align: center;
            padding: 40px;
            background: white;
            border-radius: 12px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
          }
          .icon { font-size: 64px; margin-bottom: 20px; }
          .message { font-size: 18px; color: #374151; }
        </style>
        <script>
          window.onload = function() {
            window.parent.postMessage({
              type: '${isSuccess ? 'custom_element_success_response' : 'custom_element_error_response'}',
              ${isSuccess
                ? `chargeId: '${result.transactionId}'`
                : `error: { description: '${result.message}' }`
              }
            }, '*');
          }
        </script>
      </head>
      <body>
        <div class="container">
          <div class="icon">${isSuccess ? '✅' : '❌'}</div>
          <div class="message">${result.message}</div>
        </div>
      </body>
      </html>
    `;

    res.send(html);
  } catch (error: any) {
    console.error('[Callback] Error:', error.message);
    res.status(500).send('Error processing payment callback');
  }
});

/**
 * Payment POST callback from Cardnet (for POST-based callbacks)
 */
app.post("/api/payments/callback", async (req: Request, res: Response) => {
  const params = req.body as Record<string, string>;
  console.log('[Callback POST] Received payment callback:', params);

  try {
    const result = cardnet.processCallback(params);
    return res.json(result);
  } catch (error: any) {
    console.error('[Callback POST] Error:', error.message);
    return res.status(500).json({ error: error.message });
  }
});

/**
 * Payment cancellation handler
 */
app.get("/api/payments/cancel", (req: Request, res: Response) => {
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Pago Cancelado</title>
      <style>
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          display: flex;
          justify-content: center;
          align-items: center;
          height: 100vh;
          margin: 0;
          background: #fef3c7;
        }
        .container {
          text-align: center;
          padding: 40px;
          background: white;
          border-radius: 12px;
          box-shadow: 0 4px 6px rgba(0,0,0,0.1);
        }
        .icon { font-size: 64px; margin-bottom: 20px; }
        .message { font-size: 18px; color: #374151; }
      </style>
      <script>
        window.onload = function() {
          window.parent.postMessage({
            type: 'custom_element_error_response',
            error: { description: 'El pago fue cancelado por el usuario' }
          }, '*');
        }
      </script>
    </head>
    <body>
      <div class="container">
        <div class="icon">⚠️</div>
        <div class="message">Pago cancelado</div>
      </div>
    </body>
    </html>
  `;

  res.send(html);
});

// ============================================================================
// Cardnet Configuration Endpoints (Custom Menu Link / Settings Page)
// ============================================================================

/**
 * Save Cardnet configuration for a location
 */
app.post("/api/cardnet/config", async (req: Request, res: Response) => {
  const {
    locationId,
    merchantNumber,
    merchantTerminal,
    merchantType,
    merchantName,
    acquiringInstitutionCode,
    apiKey,
    liveUrl,
    testUrl,
    isTestMode,
    force3DS,
    force3DSThreshold
  } = req.body;

  if (!locationId || !merchantNumber || !merchantTerminal) {
    return res.status(400).json({
      error: 'locationId, merchantNumber y merchantTerminal son requeridos'
    });
  }

  try {
    cardnet.saveConfiguration({
      locationId,
      merchantNumber,
      merchantTerminal,
      merchantType: merchantType || '5999',
      merchantName: merchantName || 'Mi Comercio',
      acquiringInstitutionCode: acquiringInstitutionCode || '349',
      apiKey,
      liveUrl: liveUrl || 'https://pagos.cardnet.com.do',
      testUrl: testUrl || 'https://lab.cardnet.com.do',
      isTestMode: isTestMode !== false,
      force3DS: force3DS !== false,
      force3DSThreshold: force3DSThreshold || 10000 // $100.00 in cents
    });

    console.log(`[Config] Saved Cardnet configuration for location: ${locationId}`);

    return res.json({
      success: true,
      message: 'Configuración guardada exitosamente'
    });
  } catch (error: any) {
    console.error('[Config] Error:', error.message);
    return res.status(500).json({ error: error.message });
  }
});

/**
 * Get Cardnet configuration for a location
 */
app.get("/api/cardnet/config/:locationId", async (req: Request, res: Response) => {
  const { locationId } = req.params;

  try {
    const config = cardnet.getConfiguration(locationId);

    if (!config) {
      return res.json({
        configured: false,
        message: 'No hay configuración de Cardnet para esta ubicación'
      });
    }

    // Don't expose sensitive data
    return res.json({
      configured: true,
      locationId: config.locationId,
      merchantNumber: config.merchantNumber.replace(/./g, (c, i) => i < 4 ? c : '*'),
      merchantTerminal: config.merchantTerminal.replace(/./g, (c, i) => i < 4 ? c : '*'),
      merchantName: config.merchantName,
      isTestMode: config.isTestMode,
      force3DS: config.force3DS,
      force3DSThreshold: config.force3DSThreshold
    });
  } catch (error: any) {
    console.error('[Config] Error:', error.message);
    return res.status(500).json({ error: error.message });
  }
});

/**
 * Validate Cardnet credentials
 */
app.post("/api/cardnet/validate", async (req: Request, res: Response) => {
  const { locationId } = req.body;

  if (!locationId) {
    return res.status(400).json({ error: 'locationId es requerido' });
  }

  try {
    const result = await cardnet.validateCredentials(locationId);
    return res.json(result);
  } catch (error: any) {
    console.error('[Validate] Error:', error.message);
    return res.status(500).json({ valid: false, message: error.message });
  }
});

/**
 * Delete Cardnet configuration
 */
app.delete("/api/cardnet/config/:locationId", async (req: Request, res: Response) => {
  const { locationId } = req.params;

  try {
    const deleted = cardnet.deleteConfiguration(locationId);
    return res.json({
      success: deleted,
      message: deleted
        ? 'Configuración eliminada exitosamente'
        : 'No se encontró configuración para eliminar'
    });
  } catch (error: any) {
    console.error('[Config Delete] Error:', error.message);
    return res.status(500).json({ error: error.message });
  }
});

// ============================================================================
// Webhook Handler for GHL Payment Events
// ============================================================================

/**
 * GHL Webhook handler for payment-related events
 */
app.post("/webhooks/ghl", async (req: Request, res: Response) => {
  const { type, locationId, ...data } = req.body;
  console.log(`[Webhook] Received GHL webhook: ${type}`, data);

  try {
    switch (type) {
      case 'PaymentProviderInstalled':
        console.log(`[Webhook] Payment provider installed for location: ${locationId}`);
        break;

      case 'PaymentProviderUninstalled':
        console.log(`[Webhook] Payment provider uninstalled for location: ${locationId}`);
        // Optionally clean up configuration
        // cardnet.deleteConfiguration(locationId);
        break;

      case 'SubscriptionRenewal':
        console.log(`[Webhook] Subscription renewal for location: ${locationId}`);
        // Handle subscription renewal
        break;

      default:
        console.log(`[Webhook] Unhandled webhook type: ${type}`);
    }

    return res.json({ received: true });
  } catch (error: any) {
    console.error('[Webhook] Error:', error.message);
    return res.status(500).json({ error: error.message });
  }
});

/**
 * Cardnet Webhook handler (for Cardnet notifications)
 */
app.post("/webhooks/cardnet", async (req: Request, res: Response) => {
  console.log('[Webhook Cardnet] Received:', req.body);

  try {
    const result = cardnet.processCallback(req.body);
    return res.json({ received: true, ...result });
  } catch (error: any) {
    console.error('[Webhook Cardnet] Error:', error.message);
    return res.status(500).json({ error: error.message });
  }
});

// ============================================================================
// Health Check & Info Endpoints
// ============================================================================

/**
 * Health check endpoint
 */
app.get("/health", (req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    service: 'GHL Cardnet Payment Integration',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

/**
 * Payment provider info (for GHL)
 */
app.get("/api/payments/info", (req: Request, res: Response) => {
  res.json({
    name: 'Cardnet Dominicana',
    description: 'Procesador de pagos líder en República Dominicana',
    supportedCurrencies: ['DOP', 'USD'],
    supportedPaymentTypes: ['oneTime', 'recurring', 'offSession'],
    features: {
      threeDSecure: true,
      savedCards: true,
      refunds: true,
      subscriptions: true
    },
    security: {
      mandatory3DSThreshold: 10000, // $100 USD in cents
      pciCompliant: true,
      tlsVersion: '1.2'
    }
  });
});

// ============================================================================
// Settings Page for Custom Menu Link
// ============================================================================

/**
 * Settings page - served in GHL iframe
 */
app.get("/settings", (req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'settings.html'));
});

// ============================================================================
// Static Files & Default Route
// ============================================================================

/**
 * Serve Vue.js app for main UI
 */
app.get("/", (req: Request, res: Response) => {
  res.sendFile(staticPath + "index.html");
});

// ============================================================================
// Start Server
// ============================================================================

app.listen(port, () => {
  console.log(`
╔══════════════════════════════════════════════════════════════════╗
║                                                                  ║
║   🏦 GHL Cardnet Payment Integration                             ║
║                                                                  ║
║   Server running on port ${port}                                     ║
║                                                                  ║
║   Endpoints:                                                     ║
║   • OAuth:     /authorize-handler                                ║
║   • Query URL: /api/payments/query                               ║
║   • Checkout:  /checkout                                         ║
║   • Settings:  /settings                                         ║
║   • Webhooks:  /webhooks/ghl, /webhooks/cardnet                  ║
║                                                                  ║
║   Security:                                                      ║
║   • 3DS obligatorio para transacciones > $100 USD                ║
║                                                                  ║
╚══════════════════════════════════════════════════════════════════╝
  `);
});
