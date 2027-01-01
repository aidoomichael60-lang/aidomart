export type UserRole = 'buyer' | 'seller' | 'admin';

export type SellerApplicationStatus =
  | 'Draft'
  | 'Pending Review'
  | 'Additional Information Required'
  | 'Approved'
  | 'Rejected'
  | 'Suspended';

export type OrderStatus =
  | 'Pending Seller Confirmation'
  | 'Confirmed'
  | 'Processing'
  | 'Ready for Pickup / Dispatch'
  | 'Completed'
  | 'Cancelled';

export type PaymentStatus =
  | 'Not Reported'
  | 'Payment Reported — Awaiting Seller Verification'
  | 'Payment Confirmed'
  | 'Payment Not Received'
  | 'Payment Amount Mismatch'
  | 'Payment Under Review'
  | 'Payment Cancelled'
  | 'Refund Pending'
  | 'Refunded';

export type EscrowStatus =
  | 'Not Funded'
  | 'Held Pending Handover PIN'
  | 'Released on Delivery PIN'
  | 'Disputed / Frozen'
  | 'Refunded';

export type PromotionStatus =
  | 'Draft'
  | 'Pending Review'
  | 'Published'
  | 'Rejected'
  | 'Expired'
  | 'Unpublished';

export const PLATFORM_FEE_PERCENT = 10;
export const SELLER_AGREEMENT_VERSION = '2026-01-GHS-10PCT';

export const VALID_REFUND_REASONS = [
  'Item Not Received',
  'Damaged or Defective Item',
  'Wrong Item or Variation Delivered',
  'Missing Parts or Incomplete Order',
  'Quality Significantly Different from Listing',
  'Seller Cancelled / Out of Stock',
  'Duplicate or Overcharged Payment',
] as const;

export type ValidRefundReason = (typeof VALID_REFUND_REASONS)[number];

export type RefundStage =
  | 'Requested'
  | 'Under Seller Review'
  | 'Seller Approved'
  | 'Disputed'
  | 'Under Admin Review'
  | 'Admin Approved'
  | 'Admin Rejected'
  | 'Processing Paystack Refund'
  | 'Refunded'
  | 'Cancelled';

export interface RefundEvent {
  id: number;
  stage: RefundStage | string;
  actorRole: 'buyer' | 'seller' | 'admin' | 'system' | string;
  actorName: string;
  note: string;
  createdAt: string;
}

export interface RefundRequest {
  id: number;
  orderId: number;
  orderReference: string;
  amountRequested: number;
  reasonCategory: ValidRefundReason | string;
  reasonDetails: string;
  returnAccountDetails: string;
  stage: RefundStage | string;
  sellerResponseNote: string;
  sellerRespondedAt: string | null;
  adminDecisionNote: string;
  adminDecidedAt: string | null;
  paystackRefundId: string | null;
  paystackRefundStatus: string | null;
  refundedAt: string | null;
  createdAt: string;
  updatedAt: string;
  events: RefundEvent[];
  buyerName?: string;
  buyerEmail?: string;
  buyerPhone?: string;
  sellerBusinessName?: string;
  sellerEmail?: string;
  paymentGateway?: 'manual' | 'paystack' | string;
  paystackReference?: string | null;
  paymentStatus?: PaymentStatus | string;
}

export interface PaystackProvider {
  name: string;
  code: string;
  type: 'mobile_money' | 'ghipss' | string;
  currency: string;
  active: boolean;
}

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  isMainAdmin?: boolean;
  emailVerified: boolean;
  login2faEnabled: boolean;
  soundEnabled: boolean;
  accountStatus: 'Active' | 'Restricted' | 'Suspended';
  sessionCreatedAt?: string;
  sellerProfile?: SellerProfile | null;
}

export interface SellerPaymentSettings {
  momoEnabled: boolean;
  momoProvider: string;
  momoAccountName: string;
  momoNumber: string;
  momoInstructions: string;
  bankEnabled: boolean;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankBranch: string;
  bankInstructions: string;
}

export interface SellerProfile {
  id: number;
  userId: number;
  legalName: string;
  businessName: string;
  email: string;
  phone: string;
  description: string;
  categories: string[];
  physicalAddress: string;
  locationCity: string;
  ghanaPostGps?: string;
  ghanaCardNumber?: string;
  deliveryPickupNotes: string;
  storefrontImage: string | null;
  businessPhotos: string[];
  applicationStatus: SellerApplicationStatus;
  verifiedBadge: boolean;
  adminFeedback: string | null;
  physicalInspectionConducted: boolean;
  physicalInspectionDate: string | null;
  physicalInspectionNotes: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  paymentSettings: SellerPaymentSettings;
  paystackSubaccountCode?: string;
  paystackSettlementBankCode?: string;
  paystackSettlementAccountNumber?: string;
  paystackAccountName?: string;
  paystackSettlementType?: string;
  paystackVerified?: boolean;
  paystackLastSyncedAt?: string | null;
  paystackError?: string | null;
  agreementAccepted?: boolean;
  agreementVersion?: string;
  agreementAcceptedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MarketplaceCategory {
  id: number;
  name: string;
  slug: string;
  description: string;
  active: boolean;
  productCount?: number;
}

export interface ActiveProductPromo {
  id: number;
  title: string;
  campaignType: string;
  discountPercent: number;
  discountedPrice: number;
  firstTimeOnly: boolean;
  appliesTo: 'all' | 'selected';
  expiresAt: string;
  isAutomatic: boolean;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
}

export interface QuantityTier {
  minQty: number;
  discountPercent: number;
}

export interface Product {
  id: number;
  sellerId: number;
  categoryId: number;
  categoryName: string;
  categorySlug: string;
  title: string;
  description: string;
  price: number;
  stock: number;
  sizes?: string[];
  colors?: string[];
  variations: string[];
  quantityTiers?: QuantityTier[];
  images: string[];
  published: boolean;
  moderatedReason: string | null;
  moderationStatus?: string;
  prohibitedFlags?: string[];
  duplicateOfProductId?: number | null;
  createdAt: string;
  updatedAt: string;
  activePromo?: ActiveProductPromo | null;
  seller?: {
    id: number;
    userId: number;
    businessName: string;
    description: string;
    storefrontImage: string | null;
    verifiedBadge: boolean;
    locationCity: string;
    deliveryPickupNotes: string;
    phone?: string;
  };
  ratingAvg?: number | null;
  reviewCount?: number;
}

export interface SellerTrustMetrics {
  verifiedBadge: boolean;
  physicalInspectionConducted: boolean;
  physicalInspectionDate: string | null;
  paystackEnabled: boolean;
  completedOrdersCount: number;
  pinVerifiedOrdersCount: number;
  deliverySuccessRate: number | null;
  unresolvedDisputesCount: number;
  avgRating: number | null;
  reviewCount: number;
  memberSince: string;
}

export interface WishlistItem extends Product {
  wishlistId: number;
  savedPrice: number;
  savedAt: string;
  priceDropAmount: number;
  hasPriceDrop: boolean;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedVariation: string;
  unavailableReason?: string;
  stockAdjustedNote?: string;
}

export interface OrderItem {
  id: number;
  orderId: number;
  productId: number;
  productTitle: string;
  productImage: string | null;
  selectedVariation: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  promoCodeUsed?: string | null;
  discountPercent?: number;
  discountAmount?: number;
  finalLineTotal?: number;
}

export interface PaymentHistoryEntry {
  id: number;
  action: string;
  status: PaymentStatus;
  actorName: string;
  actorRole: string;
  notes: string | null;
  createdAt: string;
}

export interface OrderPayment {
  id: number;
  orderId: number;
  orderReference: string;
  amountDue: number;
  amountReported: number | null;
  amountConfirmed: number | null;
  paymentMethod: string | null;
  paymentGateway?: 'manual' | 'paystack' | string;
  paystackReference?: string | null;
  paystackAuthorizationUrl?: string | null;
  paystackChannel?: string | null;
  paystackPaidAt?: string | null;
  gatewayVerified?: boolean;
  processingFeeAmount?: number;
  platformFeePercent?: number;
  platformFeeAmount?: number;
  sellerPayoutAmount?: number;
  transactionReference: string | null;
  reportedPaidAt: string | null;
  buyerNotes: string | null;
  status: PaymentStatus;
  verifiedByName: string | null;
  verifiedAt: string | null;
  sellerNotes: string | null;
  escrowStatus?: EscrowStatus | string;
  escrowReleasedAt?: string | null;
  escrowReleaseTrigger?: string;
  history: PaymentHistoryEntry[];
}

export interface OrderTrackingEvent {
  id: number;
  stage: string;
  location: string;
  note: string;
  courierName?: string;
  waybillNumber?: string;
  actorRole: string;
  createdAt: string;
}

export interface Order {
  id: number;
  orderReference: string;
  checkoutBatchRef: string;
  buyerId: number;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  sellerId: number;
  sellerBusinessName: string;
  sellerVerifiedBadge: boolean;
  sellerPhone?: string;
  sellerPaystackEnabled?: boolean;
  sellerPaymentSettings?: SellerPaymentSettings;
  fulfillmentMethod: 'Delivery' | 'Pickup';
  deliveryAddress: string;
  deliveryNotes: string;
  promoCodeUsed: string | null;
  discountPercent: number;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  processingFeeAmount?: number;
  totalPayableWithFee?: number;
  orderStatus: OrderStatus;
  trackingStage?: string;
  trackingLocation?: string;
  trackingNote?: string;
  estimatedDelivery?: string;
  courierContact?: string;
  courierName?: string;
  waybillNumber?: string;
  deliveryPin?: string;
  hasDeliveryPin?: boolean;
  deliveryConfirmedBy?: string;
  deliveryConfirmedAt?: string | null;
  hasRiderLink?: boolean;
  riderTrackingActive?: boolean;
  riderLat?: number | null;
  riderLng?: number | null;
  riderHeading?: number | null;
  riderSpeedKmh?: number | null;
  riderUpdatedAt?: string | null;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
  trackingEvents?: OrderTrackingEvent[];
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  payment: OrderPayment;
  refundRequest?: RefundRequest | null;
}

export interface ChatMessage {
  id: number;
  buyerId: number;
  sellerId: number;
  senderId: number;
  productId: number | null;
  productTitle: string | null;
  orderId: number | null;
  orderReference: string | null;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface BuyerConversation {
  sellerId: number;
  sellerBusinessName: string;
  sellerVerifiedBadge: boolean;
  sellerPhone: string;
  storefrontImage: string | null;
  unreadCount: number;
  lastMessage: string;
  lastAt: string | null;
  messages: ChatMessage[];
}

export interface SellerConversation {
  buyerId: number;
  buyerName: string;
  buyerPhone: string;
  unreadCount: number;
  lastMessage: string;
  lastAt: string | null;
  messages: ChatMessage[];
}

export interface ProductReview {
  id: number;
  productId: number;
  productTitle?: string;
  orderId: number;
  buyerId: number;
  buyerName: string;
  rating: number;
  comment: string;
  sellerResponse: string | null;
  createdAt: string;
}

export interface PromoCode {
  id: number;
  code: string;
  title: string;
  campaignType: string;
  discountPercent: number;
  appliesTo: 'all' | 'selected';
  firstTimeOnly: boolean;
  newAccountDays?: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
  isAutomatic: boolean;
  startsAt: string;
  expiresAt: string;
  manuallyEnded: boolean;
  effectiveStatus: 'Active' | 'Scheduled' | 'Expired' | 'Deactivated';
  sellerId: number;
  sellerBusinessName?: string;
  createdByUserId: number;
  createdByName: string;
  createdByRole: UserRole;
  extensionCount: number;
  productIds: number[];
  products: Array<{
    id: number;
    title: string;
    price: number;
    published: boolean;
  }>;
  usageCount: number;
  totalDiscountGranted: number;
  createdAt: string;
  updatedAt?: string;
}

export interface SellerPromotion {
  id: number;
  sellerId: number;
  sellerBusinessName: string;
  productId: number | null;
  productTitle: string | null;
  title: string;
  description: string;
  bannerImage: string | null;
  status: PromotionStatus;
  startsAt: string | null;
  expiresAt: string | null;
  adminNote: string | null;
  discountPercent?: number | null;
  promoCode?: string | null;
  isAutomaticPromo?: boolean;
  createdAt: string;
}

export interface Complaint {
  id: number;
  orderId: number | null;
  orderReference: string | null;
  reporterId: number;
  reporterName: string;
  reporterRole: UserRole;
  targetSellerId: number | null;
  targetSellerName: string | null;
  subject: string;
  message: string;
  status: 'Open' | 'Under Review' | 'Resolved' | 'Closed';
  sellerResponse: string | null;
  adminNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: number;
  userId: number;
  title: string;
  message: string;
  link: string | null;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export type AnalyticsTimeframe = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface AnalyticsPeriodSummary {
  label: string;
  grossSales: number;
  netEarnings: number;
  platformFees: number;
  ordersCount: number;
  paidOrdersCount: number;
  pendingOrdersCount: number;
  cancelledOrdersCount: number;
  refundedAmount: number;
  aov: number;
  previousGrossSales: number;
  growthPercent: number | null;
}

export interface AnalyticsSeriesPoint {
  key: string;
  label: string;
  shortLabel: string;
  ordersCount: number;
  paidOrdersCount: number;
  grossSales: number;
  netEarnings: number;
  platformFees: number;
  aov: number;
}

export interface YearlyComparisonRow {
  year: number;
  ordersCount: number;
  paidOrdersCount: number;
  cancelledOrdersCount: number;
  grossSales: number;
  netEarnings: number;
  platformFees: number;
  refundedAmount: number;
  aov: number;
  completionRate: number;
  bestMonthLabel: string | null;
  bestMonthNetEarnings: number;
}

export interface AnalyticsTopProduct {
  productId: number;
  title: string;
  categoryName: string;
  unitsSold: number;
  ordersCount: number;
  grossSales: number;
  netEarnings: number;
  currentStock: number;
  published: boolean;
}

export interface AnalyticsCategoryStat {
  categoryName: string;
  unitsSold: number;
  ordersCount: number;
  grossSales: number;
  netEarnings: number;
  sharePercent: number;
}

export interface AnalyticsRecentTransaction {
  orderId: number;
  orderReference: string;
  buyerFirstName: string;
  totalAmount: number;
  netEarnings: number;
  paymentStatus: string;
  orderStatus: string;
  fulfillmentMethod: string;
  createdAt: string;
}

export interface SellerAnalyticsReport {
  generatedAt: string;
  timeframe: AnalyticsTimeframe;
  selectedYear: number;
  availableYears: number[];
  summaries: {
    daily: AnalyticsPeriodSummary;
    weekly: AnalyticsPeriodSummary;
    monthly: AnalyticsPeriodSummary;
    yearly: AnalyticsPeriodSummary;
    allTime: {
      grossSales: number;
      netEarnings: number;
      platformFees: number;
      ordersCount: number;
      paidOrdersCount: number;
      aov: number;
    };
  };
  series: AnalyticsSeriesPoint[];
  yearlyComparison: YearlyComparisonRow[];
  topProducts: AnalyticsTopProduct[];
  categoryPerformance: AnalyticsCategoryStat[];
  fulfillmentBreakdown: Array<{
    method: string;
    ordersCount: number;
    grossSales: number;
    sharePercent: number;
  }>;
  customerMetrics: {
    uniqueBuyers: number;
    repeatBuyers: number;
    repeatRatePercent: number;
    averageRating: number;
    totalReviews: number;
  };
  operationalHealth: {
    paymentConfirmationRate: number;
    orderCompletionRate: number;
    refundRate: number;
    cancelledOrdersCount: number;
    lowStockCount: number;
    outOfStockCount: number;
    pendingPaymentCheckCount: number;
    readyToFulfillCount: number;
  };
  recentTransactions: AnalyticsRecentTransaction[];
  strategicInsights: string[];
}

export interface PublicSiteInfo {
  marketplaceName: string;
  liveUrl: string;
  commissionPercent: number;
  paystackConfigured: boolean;
  paystackLive: boolean;
  support: {
    adminTitle: string;
    contactName: string;
    email: string;
    phone: string;
    whatsappDisplay: string;
    whatsappUrl: string;
    supportHours: string;
    operatingRegion: string;
    publicGatewayNotice: string;
  };
  stats: {
    approvedSellers: number;
    publishedProducts: number;
    publicReviews: number;
  };
}

export interface FaqEntry {
  id: number;
  category: 'buyer' | 'seller' | 'payment';
  question: string;
  answer: string;
  sortOrder: number;
  isPublished?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PublicFeedbackReview {
  id: number;
  productId: number;
  productTitle: string;
  productImage: string;
  sellerUserId: number;
  sellerBusinessName: string;
  sellerVerified: boolean;
  buyerDisplayName: string;
  rating: number;
  comment: string;
  sellerResponse: string | null;
  createdAt: string;
}

export interface PolicySectionItem {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface PolicyDocument {
  slug: string;
  title: string;
  subtitle: string;
  lastUpdated: string;
  isCustomized?: boolean;
  sections: PolicySectionItem[];
}

export interface AdminContactSubmission {
  id: number;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  status: 'New' | 'In Progress' | 'Resolved';
  adminNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminReviewModeration {
  id: number;
  productId: number;
  productTitle: string;
  sellerBusinessName: string;
  buyerName: string;
  rating: number;
  comment: string;
  sellerResponse: string | null;
  isPublicHidden: boolean;
  adminModerationNote: string;
  createdAt: string;
  openReportCount?: number;
  reportReasons?: string;
}


