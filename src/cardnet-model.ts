/**
 * Cardnet Integration Model
 * Stores merchant configurations and transaction data for Cardnet Dominicana
 */

export interface CardnetMerchantConfig {
  locationId: string;
  merchantNumber: string;        // Número de afiliado (15 chars)
  merchantTerminal: string;      // Número de terminal (12 chars)
  merchantType: string;          // Código de categoría del comercio (MCC)
  merchantName: string;          // Nombre del comercio (max 40 chars)
  acquiringInstitutionCode: string; // Código institución adquiriente
  apiKey?: string;               // API Key para validación
  liveUrl: string;               // URL de producción de Cardnet
  testUrl: string;               // URL de sandbox de Cardnet
  isTestMode: boolean;           // Modo de prueba activo
  force3DS: boolean;             // Forzar 3DS siempre
  force3DSThreshold: number;     // Monto mínimo para forzar 3DS (default: 100 USD)
  createdAt: Date;
  updatedAt: Date;
}

export interface CardnetTransaction {
  transactionId: string;
  locationId: string;
  contactId?: string;
  orderId?: string;
  amount: number;
  currency: string;
  tax: number;
  status: CardnetTransactionStatus;
  responseCode?: string;
  responseMessage?: string;
  authorizationCode?: string;
  referenceNumber?: string;
  cardLastFour?: string;
  cardBrand?: string;
  is3DS: boolean;
  sessionId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export enum CardnetTransactionStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  APPROVED = 'approved',
  DECLINED = 'declined',
  EXPIRED = 'expired',
  ERROR = 'error',
  REFUNDED = 'refunded',
  CANCELLED = 'cancelled'
}

export interface CardnetPaymentMethod {
  id: string;
  locationId: string;
  contactId: string;
  cardLastFour: string;
  cardBrand: string;
  expiryMonth: string;
  expiryYear: string;
  cardholderName: string;
  tokenId?: string;
  isDefault: boolean;
  createdAt: Date;
}

export interface CardnetSubscription {
  id: string;
  locationId: string;
  contactId: string;
  paymentMethodId: string;
  amount: number;
  currency: string;
  interval: 'day' | 'week' | 'month' | 'year';
  intervalCount: number;
  status: 'active' | 'cancelled' | 'paused' | 'past_due';
  nextBillingDate: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Cardnet response codes mapping
export const CARDNET_RESPONSE_CODES: { [key: string]: { status: CardnetTransactionStatus; message: string } } = {
  '00': { status: CardnetTransactionStatus.APPROVED, message: 'Transacción aprobada' },
  '01': { status: CardnetTransactionStatus.DECLINED, message: 'Referir al emisor' },
  '02': { status: CardnetTransactionStatus.DECLINED, message: 'Referir al emisor, condición especial' },
  '03': { status: CardnetTransactionStatus.DECLINED, message: 'Comercio inválido' },
  '04': { status: CardnetTransactionStatus.DECLINED, message: 'Recoger tarjeta' },
  '05': { status: CardnetTransactionStatus.DECLINED, message: 'No autorizada' },
  '06': { status: CardnetTransactionStatus.ERROR, message: 'Error' },
  '07': { status: CardnetTransactionStatus.DECLINED, message: 'Recoger tarjeta, condición especial' },
  '12': { status: CardnetTransactionStatus.DECLINED, message: 'Transacción inválida' },
  '13': { status: CardnetTransactionStatus.DECLINED, message: 'Monto inválido' },
  '14': { status: CardnetTransactionStatus.DECLINED, message: 'Tarjeta inválida' },
  '15': { status: CardnetTransactionStatus.DECLINED, message: 'Emisor no existe' },
  '30': { status: CardnetTransactionStatus.ERROR, message: 'Error de formato' },
  '41': { status: CardnetTransactionStatus.DECLINED, message: 'Tarjeta perdida' },
  '43': { status: CardnetTransactionStatus.DECLINED, message: 'Tarjeta robada' },
  '51': { status: CardnetTransactionStatus.DECLINED, message: 'Fondos insuficientes' },
  '54': { status: CardnetTransactionStatus.EXPIRED, message: 'Tarjeta expirada' },
  '55': { status: CardnetTransactionStatus.DECLINED, message: 'PIN incorrecto' },
  '57': { status: CardnetTransactionStatus.DECLINED, message: 'Transacción no permitida' },
  '58': { status: CardnetTransactionStatus.DECLINED, message: 'Transacción no permitida en terminal' },
  '61': { status: CardnetTransactionStatus.DECLINED, message: 'Excede límite de monto' },
  '62': { status: CardnetTransactionStatus.DECLINED, message: 'Tarjeta restringida' },
  '63': { status: CardnetTransactionStatus.DECLINED, message: 'Violación de seguridad' },
  '65': { status: CardnetTransactionStatus.DECLINED, message: 'Excede límite de frecuencia' },
  '75': { status: CardnetTransactionStatus.DECLINED, message: 'Excede intentos de PIN' },
  '76': { status: CardnetTransactionStatus.DECLINED, message: 'Cuenta no encontrada' },
  '78': { status: CardnetTransactionStatus.DECLINED, message: 'Cuenta bloqueada' },
  '80': { status: CardnetTransactionStatus.DECLINED, message: 'Fecha de expiración inválida' },
  '82': { status: CardnetTransactionStatus.DECLINED, message: 'CVV inválido' },
  '83': { status: CardnetTransactionStatus.DECLINED, message: 'No se puede verificar PIN' },
  '85': { status: CardnetTransactionStatus.APPROVED, message: 'Verificación exitosa' },
  '91': { status: CardnetTransactionStatus.ERROR, message: 'Emisor no disponible' },
  '92': { status: CardnetTransactionStatus.ERROR, message: 'Destino no encontrado' },
  '93': { status: CardnetTransactionStatus.DECLINED, message: 'Transacción no puede completarse' },
  '94': { status: CardnetTransactionStatus.ERROR, message: 'Transacción duplicada' },
  '96': { status: CardnetTransactionStatus.ERROR, message: 'Error del sistema' },
  'TF': { status: CardnetTransactionStatus.DECLINED, message: 'Fallo en autenticación 3DS' },
  'TO': { status: CardnetTransactionStatus.ERROR, message: 'Tiempo de espera agotado' }
};

/**
 * CardnetModel - In-memory storage for merchant configurations and transactions
 * NOTE: In production, replace with a proper database (PostgreSQL, MongoDB, etc.)
 */
export class CardnetModel {
  private merchantConfigs: { [locationId: string]: CardnetMerchantConfig } = {};
  private transactions: { [transactionId: string]: CardnetTransaction } = {};
  private paymentMethods: { [id: string]: CardnetPaymentMethod } = {};
  private subscriptions: { [id: string]: CardnetSubscription } = {};
  private contactPaymentMethods: { [contactId: string]: string[] } = {}; // Maps contactId to payment method IDs

  // =============== Merchant Configuration Methods ===============

  saveMerchantConfig(config: CardnetMerchantConfig): void {
    config.updatedAt = new Date();
    if (!this.merchantConfigs[config.locationId]) {
      config.createdAt = new Date();
    }
    this.merchantConfigs[config.locationId] = config;
    console.log(`[CardnetModel] Saved merchant config for location: ${config.locationId}`);
  }

  getMerchantConfig(locationId: string): CardnetMerchantConfig | null {
    return this.merchantConfigs[locationId] || null;
  }

  deleteMerchantConfig(locationId: string): boolean {
    if (this.merchantConfigs[locationId]) {
      delete this.merchantConfigs[locationId];
      console.log(`[CardnetModel] Deleted merchant config for location: ${locationId}`);
      return true;
    }
    return false;
  }

  hasMerchantConfig(locationId: string): boolean {
    return !!this.merchantConfigs[locationId];
  }

  // =============== Transaction Methods ===============

  saveTransaction(transaction: CardnetTransaction): void {
    transaction.updatedAt = new Date();
    if (!this.transactions[transaction.transactionId]) {
      transaction.createdAt = new Date();
    }
    this.transactions[transaction.transactionId] = transaction;
    console.log(`[CardnetModel] Saved transaction: ${transaction.transactionId}`);
  }

  getTransaction(transactionId: string): CardnetTransaction | null {
    return this.transactions[transactionId] || null;
  }

  updateTransactionStatus(
    transactionId: string,
    status: CardnetTransactionStatus,
    responseCode?: string,
    responseMessage?: string,
    authorizationCode?: string
  ): boolean {
    const transaction = this.transactions[transactionId];
    if (transaction) {
      transaction.status = status;
      transaction.responseCode = responseCode;
      transaction.responseMessage = responseMessage;
      transaction.authorizationCode = authorizationCode;
      transaction.updatedAt = new Date();
      console.log(`[CardnetModel] Updated transaction ${transactionId} to status: ${status}`);
      return true;
    }
    return false;
  }

  getTransactionsByLocation(locationId: string): CardnetTransaction[] {
    return Object.values(this.transactions).filter(t => t.locationId === locationId);
  }

  getTransactionsByContact(contactId: string): CardnetTransaction[] {
    return Object.values(this.transactions).filter(t => t.contactId === contactId);
  }

  // =============== Payment Method Methods ===============

  savePaymentMethod(paymentMethod: CardnetPaymentMethod): void {
    this.paymentMethods[paymentMethod.id] = paymentMethod;

    // Add to contact's payment methods list
    if (!this.contactPaymentMethods[paymentMethod.contactId]) {
      this.contactPaymentMethods[paymentMethod.contactId] = [];
    }
    if (!this.contactPaymentMethods[paymentMethod.contactId].includes(paymentMethod.id)) {
      this.contactPaymentMethods[paymentMethod.contactId].push(paymentMethod.id);
    }

    console.log(`[CardnetModel] Saved payment method: ${paymentMethod.id} for contact: ${paymentMethod.contactId}`);
  }

  getPaymentMethod(id: string): CardnetPaymentMethod | null {
    return this.paymentMethods[id] || null;
  }

  getPaymentMethodsByContact(contactId: string, locationId: string): CardnetPaymentMethod[] {
    const methodIds = this.contactPaymentMethods[contactId] || [];
    return methodIds
      .map(id => this.paymentMethods[id])
      .filter(pm => pm && pm.locationId === locationId);
  }

  deletePaymentMethod(id: string): boolean {
    const paymentMethod = this.paymentMethods[id];
    if (paymentMethod) {
      // Remove from contact's list
      const contactMethods = this.contactPaymentMethods[paymentMethod.contactId];
      if (contactMethods) {
        const index = contactMethods.indexOf(id);
        if (index > -1) {
          contactMethods.splice(index, 1);
        }
      }
      delete this.paymentMethods[id];
      console.log(`[CardnetModel] Deleted payment method: ${id}`);
      return true;
    }
    return false;
  }

  // =============== Subscription Methods ===============

  saveSubscription(subscription: CardnetSubscription): void {
    subscription.updatedAt = new Date();
    if (!this.subscriptions[subscription.id]) {
      subscription.createdAt = new Date();
    }
    this.subscriptions[subscription.id] = subscription;
    console.log(`[CardnetModel] Saved subscription: ${subscription.id}`);
  }

  getSubscription(id: string): CardnetSubscription | null {
    return this.subscriptions[id] || null;
  }

  getSubscriptionsByContact(contactId: string, locationId: string): CardnetSubscription[] {
    return Object.values(this.subscriptions)
      .filter(s => s.contactId === contactId && s.locationId === locationId);
  }

  updateSubscriptionStatus(id: string, status: CardnetSubscription['status']): boolean {
    const subscription = this.subscriptions[id];
    if (subscription) {
      subscription.status = status;
      subscription.updatedAt = new Date();
      return true;
    }
    return false;
  }

  cancelSubscription(id: string): boolean {
    return this.updateSubscriptionStatus(id, 'cancelled');
  }

  // =============== Utility Methods ===============

  generateTransactionId(): string {
    return `TXN_${Date.now()}_${Math.random().toString(36).substring(2, 9).toUpperCase()}`;
  }

  generatePaymentMethodId(): string {
    return `PM_${Date.now()}_${Math.random().toString(36).substring(2, 9).toUpperCase()}`;
  }

  generateSubscriptionId(): string {
    return `SUB_${Date.now()}_${Math.random().toString(36).substring(2, 9).toUpperCase()}`;
  }
}
