export type FaqCategory = 'buyer' | 'seller' | 'payment';

export interface DefaultFaqSeed {
  category: FaqCategory;
  question: string;
  answer: string;
  sortOrder: number;
}

export interface PolicySection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface PolicyDocumentData {
  slug: string;
  title: string;
  subtitle: string;
  lastUpdated: string;
  sections: PolicySection[];
}

export const DEFAULT_FAQS: DefaultFaqSeed[] = [
  // BUYER QUESTIONS (11)
  {
    category: 'buyer',
    sortOrder: 1,
    question: 'What is AIDOOMART?',
    answer:
      'AIDOOMART is a multi-vendor online marketplace that connects buyers directly with approved independent businesses and individual sellers. Rather than operating as a single retail store holding its own stock, AIDOOMART provides verified seller storefronts, product discovery, structured checkout, order tracking, buyer-seller messaging, and dispute escalation.',
  },
  {
    category: 'buyer',
    sortOrder: 2,
    question: 'How do I create a buyer account?',
    answer:
      'Click "Register" in the navigation bar, select "Buyer Account", enter your full name, email address, optional phone number, and a strong password (or continue with Google where enabled), then verify your email address using the 6-digit verification code sent to your inbox.',
  },
  {
    category: 'buyer',
    sortOrder: 3,
    question: 'How do I purchase a product?',
    answer:
      'Browse the Shop or any approved Seller Storefront, select your preferred size, color, or variation, add items to your cart, and open Checkout while signed into a Buyer account. Choose Delivery or Seller Pickup, confirm your contact phone number and address, apply any valid seller promotional code, place your order, and complete payment.',
  },
  {
    category: 'buyer',
    sortOrder: 4,
    question: 'How do I know whether a seller is verified?',
    answer:
      'Only sellers whose applications and supporting details have been reviewed and approved by an AIDOOMART Administrator can publish products on the marketplace. Sellers who have passed additional verification or inspection checks display a Verified Seller badge on their storefront and product listings.',
  },
  {
    category: 'buyer',
    sortOrder: 5,
    question: 'How do I track my order?',
    answer:
      'Every order receives a unique reference code (for example, AM-XXXX). You can enter that code on the public Track Order page—or open Order Details in your Buyer Dashboard—to view timeline milestones, courier details, and a live 3D GPS motorbike map whenever the seller activates dispatch rider tracking.',
  },
  {
    category: 'buyer',
    sortOrder: 6,
    question: 'Can I contact a seller?',
    answer:
      'Yes. Signed-in buyers can message sellers directly from product pages and inside Buyer Order Details using AIDOOMART’s built-in buyer-seller messaging system, and seller phone numbers are also displayed on approved storefronts and order records.',
  },
  {
    category: 'buyer',
    sortOrder: 7,
    question: 'How do I submit a review?',
    answer:
      'To protect review authenticity, product ratings and written reviews can only be submitted after an order has been completed. Once your order status reaches Completed, open the product page or your completed order details to submit a 1-to-5-star rating and review.',
  },
  {
    category: 'buyer',
    sortOrder: 8,
    question: 'What happens if my order is delayed?',
    answer:
      'First check your order tracking timeline and message the seller from your Order Details page to request a dispatch update. If the seller does not respond within a reasonable timeframe or fails to dispatch, you can submit a complaint or initiate a formal refund claim from your Buyer Dashboard.',
  },
  {
    category: 'buyer',
    sortOrder: 9,
    question: 'What should I do if I receive a damaged or incorrect product?',
    answer:
      'Do not mark the delivery as satisfied without recording the issue. Open the affected order in your Buyer Dashboard, message the seller immediately with clear details, and submit a Refund Request choosing the appropriate reason (such as "Damaged or Defective Item" or "Wrong Item or Variation Delivered") or file an Admin complaint.',
  },
  {
    category: 'buyer',
    sortOrder: 10,
    question: 'How can I request a refund?',
    answer:
      'Open the order in your Buyer Dashboard. If payment has not yet been confirmed, you may cancel eligible orders before dispatch. Once payment has been confirmed, click "Request Refund", choose a valid reason category, describe the issue in detail, provide return MoMo/bank details where applicable, and submit. The seller reviews your claim first, and any disputed claim can be escalated for AIDOOMART Administrator arbitration.',
  },
  {
    category: 'buyer',
    sortOrder: 11,
    question: 'How can I contact customer support?',
    answer:
      'Visit our Contact Us page to submit a support message directly to the AIDOOMART Administrator, or reach us by phone, email, or WhatsApp using the published support contact details in the website footer and Contact page.',
  },

  // SELLER QUESTIONS (11)
  {
    category: 'seller',
    sortOrder: 12,
    question: 'How do I become a seller?',
    answer:
      'Go to Register, choose "Seller Account", enter your legal name, business/trading name, phone number, email, city, physical operating address, product categories, and delivery/pickup arrangements, review and accept the AIDOOMART Seller Platform Agreement, verify your email, and upload supporting verification documents in your Seller Dashboard.',
  },
  {
    category: 'seller',
    sortOrder: 13,
    question: 'Is seller approval required?',
    answer:
      'Yes. All seller applications undergo mandatory administrative review before any storefront or product listing becomes visible to shoppers. Unapproved, draft, rejected, or suspended seller accounts cannot publish products to the marketplace.',
  },
  {
    category: 'seller',
    sortOrder: 14,
    question: 'What documents are required?',
    answer:
      'During onboarding inside the Seller Dashboard, sellers submit their valid Ghana Card ID number and front/back scan for identity verification (KYC), accurate physical and GhanaPostGPS operating address details, business or storefront photos, and any applicable business registration certificate (such as ORC registration documents). All Ghana Card and verification files are kept strictly confidential in private non-public storage for Administrator review only.',
  },
  {
    category: 'seller',
    sortOrder: 15,
    question: 'Can I register without having a physical shop?',
    answer:
      'Yes, provided you supply a truthful operating address/dispatch location, valid Ghana Card identification, accurate phone/email contact details, and clear delivery or pickup arrangements for buyers.',
  },
  {
    category: 'seller',
    sortOrder: 16,
    question: 'How do I upload products?',
    answer:
      'Once your seller application is Approved, sign into your Seller Dashboard, open the Products tab, enter the product title, category, description, GHS price, stock quantity, optional sizes/colors/variations, and upload product photos. Prohibited or duplicate listings are automatically screened.',
  },
  {
    category: 'seller',
    sortOrder: 17,
    question: 'How does the 10% commission work?',
    answer:
      'AIDOOMART applies a transparent 10% platform commission on completed product sales. For example, if a customer pays GHS 100.00 for an order, GHS 10.00 (10%) is retained as AIDOOMART platform commission and GHS 90.00 (90%) is allocated as the seller share before any applicable payment provider transfer or settlement charges.',
  },
  {
    category: 'seller',
    sortOrder: 18,
    question: 'When do I receive payment?',
    answer:
      'AIDOOMART uses integrated payment gateway Subaccounts / Split Payments so the 10% platform commission and 90% seller share are separated automatically once your verified Mobile Money or bank settlement account is linked and online gateway settlement is active. Funds settle directly to your verified payout account on the payment gateway schedule, while order delivery is tracked via the 6-digit Handover PIN and subject to our refund & dispute rules.',
  },
  {
    category: 'seller',
    sortOrder: 19,
    question: 'How do I manage orders?',
    answer:
      'Inside your Seller Dashboard Orders tab, you can confirm payment receipt, verify your 6-digit handover/delivery workflow, update fulfillment stages (Processing, Packed, Out for Delivery, Ready for Pickup), share a one-time GPS tracking link with your dispatch rider, and mark orders completed.',
  },
  {
    category: 'seller',
    sortOrder: 20,
    question: 'How do I communicate with buyers?',
    answer:
      'You can reply to buyer inquiries and order messages directly inside the Messages section of your Seller Dashboard, and contact buyers by telephone when coordinating delivery or storefront pickup.',
  },
  {
    category: 'seller',
    sortOrder: 21,
    question: 'What happens if a buyer complains?',
    answer:
      'Complaints and refund requests appear immediately in your Seller Dashboard. Sellers are expected to respond promptly with truthful fulfillment records, courier details, or resolution offers. Unresolved or disputed claims are reviewed by the AIDOOMART Administrator, whose arbitration ruling is binding on the platform.',
  },
  {
    category: 'seller',
    sortOrder: 22,
    question: 'Can my seller account be suspended?',
    answer:
      'Yes. Selling prohibited or counterfeit goods, misrepresenting stock or pricing, failing to fulfill paid orders, uploading duplicate spam listings, or engaging in fraudulent activity can lead to product takedown, account restriction, or permanent suspension by the AIDOOMART Administrator.',
  },

  // PAYMENT QUESTIONS (5)
  {
    category: 'payment',
    sortOrder: 23,
    question: 'What payment methods are supported?',
    answer:
      'AIDOOMART is designed to process online checkout in Ghana Cedis (GHS) via Mobile Money (MTN MoMo, Telecel Cash, AT Money) and Debit/Credit Cards through integrated payment gateway checkout when active and linked to a seller’s verified settlement profile.',
  },
  {
    category: 'payment',
    sortOrder: 24,
    question: 'How are payments processed?',
    answer:
      'When you place an order at Checkout and proceed to online payment, the order amount in GHS is sent for server-verified gateway checkout with a unique transaction reference. Once the gateway confirms payment, the server validates the paid amount and currency before updating order payment status.',
  },
  {
    category: 'payment',
    sortOrder: 25,
    question: 'How are refunds handled?',
    answer:
      'AIDOOMART uses a staged refund workflow: the buyer submits a refund claim with a reason category and explanation; the seller reviews and either approves or disputes the claim; disputed or escalated claims are reviewed by an AIDOOMART Administrator. Approved online refunds are submitted back to the original payment channel via the payment gateway, or settled via verified manual reversal where applicable.',
  },
  {
    category: 'payment',
    sortOrder: 26,
    question: 'What happens if a payment fails?',
    answer:
      'If a Mobile Money prompt times out, lacks sufficient balance, or a card attempt fails, your order payment remains unpaid ("Not Reported") and no order fulfillment proceeds. You can open the order inside your Buyer Dashboard to retry payment or click "I Have Made Payment — Check Status" if funds were debited and need server re-verification.',
  },
  {
    category: 'payment',
    sortOrder: 27,
    question: 'How are transaction disputes handled?',
    answer:
      'Buyers can dispute an unpaid/failed confirmation check, request a staged refund, or submit a marketplace complaint linked to their order reference. Both buyer and seller statements, payment references, tracking events, and handover PIN confirmation logs are audited by the AIDOOMART Administrator to reach a fair resolution.',
  },
];

export const DEFAULT_POLICIES: Record<string, PolicyDocumentData> = {
  terms: {
    slug: 'terms',
    title: 'Terms of Service',
    subtitle: 'Marketplace rules, multi-vendor responsibilities, commission terms, and account governance.',
    lastUpdated: 'December 2026',
    sections: [
      {
        heading: '1. Overview of AIDOOMART as a Multi-Vendor Marketplace',
        paragraphs: [
          'AIDOOMART ("AIDOOMART", "the Platform", "we", or "us") operates an online multi-vendor e-commerce marketplace connecting independent buyers with approved independent third-party sellers across Ghana.',
          'AIDOOMART is not a conventional single-merchant retail store and does not manufacture, warehouse, inspect every physical parcel, or own the inventory listed by independent sellers unless expressly stated on a specific listing.',
        ],
      },
      {
        heading: '2. Acceptance of Terms',
        paragraphs: [
          'By browsing AIDOOMART, creating a buyer or seller account, listing products, or placing an order, you agree to comply with these Terms of Service and our Privacy Policy, Shipping & Delivery Policy, Refund Policy, and Seller Policy.',
        ],
      },
      {
        heading: '3. Eligibility & Account Registration',
        paragraphs: [
          'You must provide accurate, complete, and current registration information, verify your email address, and be legally capable of entering into binding transactions under applicable Ghanaian law.',
        ],
      },
      {
        heading: '4. Account Security & One-Time Verification',
        paragraphs: [
          'You are responsible for safeguarding your password, email verification codes, login OTPs, and 6-digit delivery handover PINs. Notify AIDOOMART support immediately if you suspect unauthorized access to your account.',
        ],
      },
      {
        heading: '5. Seller Onboarding & Mandatory Admin Approval',
        paragraphs: [
          'Prospective sellers must submit a complete application including legal name, trading name, operating address, telephone number, business description, supporting identification/business verification documents, and acceptance of the Seller Platform Agreement.',
          'All seller applications undergo administrative review. Only Approved sellers with Active account status may publish products or receive orders.',
        ],
      },
      {
        heading: '6. Independent Seller Responsibilities',
        paragraphs: [
          'Each approved seller acts as an independent merchant responsible for product authenticity, accurate titles/descriptions/photos, pricing, stock availability, packaging, lawful tax/regulatory compliance, and timely fulfillment or customer pickup.',
        ],
      },
      {
        heading: '7. Prohibited Items & Content Standards',
        paragraphs: [
          'Sellers may not list illegal goods, counterfeit/pirated items, stolen property, weapons, hazardous materials, unapproved regulated substances, deceptive listings, or duplicate spam products. AIDOOMART enforces automated keyword screening and manual moderation and may hide, reject, or remove non-compliant listings without notice.',
        ],
      },
      {
        heading: '8. Pricing, Currency & Promotional Codes',
        paragraphs: [
          'All marketplace prices are displayed in Ghana Cedis (GHS). Sellers control their own product prices and any store-specific or product-specific promotional codes created through their Seller Dashboard. Orders are calculated server-side based on verified catalog pricing and active promotional rules.',
        ],
      },
      {
        heading: '9. Marketplace Commission (10%)',
        paragraphs: [
          'AIDOOMART charges a transparent 10% platform commission on completed marketplace sales. For example, on a GHS 100.00 order, GHS 10.00 (10%) represents the AIDOOMART platform commission and GHS 90.00 (90%) represents the seller share before any applicable provider transfer or settlement charges.',
        ],
      },
      {
        heading: '10. Payment Processing & Verification',
        paragraphs: [
          'Where online payment gateway checkout is active and linked to a verified seller payout profile, buyers pay in GHS via supported Mobile Money (MTN MoMo, Telecel Cash, AT Money) or Card methods. All online transactions undergo server-side gateway verification checking payment status, exact amount, and currency before an order is confirmed paid.',
        ],
      },
      {
        heading: '11. Multi-Seller Orders & Separate Fulfillment',
        paragraphs: [
          'If a buyer checks out with products from multiple independent sellers in one cart, AIDOOMART automatically splits checkout into separate seller-specific orders, each with its own unique tracking reference and independent fulfillment workflow.',
        ],
      },
      {
        heading: '12. Order Tracking, Delivery & Handover PIN',
        paragraphs: [
          'Sellers must fulfill confirmed orders via Delivery or Seller Pickup as chosen at checkout and update tracking stages honestly. Buyers receive a 6-digit Handover Delivery PIN after payment confirmation to confirm receipt upon handover or verify completion inside their Buyer Dashboard.',
        ],
      },
      {
        heading: '13. Cancellations, Returns & Refunds',
        paragraphs: [
          'Cancellations and refunds are governed by AIDOOMART’s Refund, Return & Cancellation Policy. Confirmed payments are subject to staged seller review and Administrator arbitration in the event of a dispute.',
        ],
      },
      {
        heading: '14. Buyer Reviews & Customer Feedback',
        paragraphs: [
          'Only buyers with Completed orders for a specific product may submit verified product ratings and reviews. Reviews must reflect genuine purchase experiences and must not contain abusive language, spam, or misleading statements. AIDOOMART reserves the right to hide reviews that violate platform standards without altering genuine ratings.',
        ],
      },
      {
        heading: '15. Buyer-Seller Communication & Off-Platform Conduct',
        paragraphs: [
          'Buyers and sellers should communicate through AIDOOMART’s order messaging tools so transaction records remain auditable in case of a dispute. Users must not harass, defraud, or abuse other marketplace participants.',
        ],
      },
      {
        heading: '16. Dispute Resolution & Admin Arbitration',
        paragraphs: [
          'Where a buyer and seller cannot resolve an order, delivery, quality, or refund disagreement directly, either party may escalate the matter via Refund Dispute or Complaints. AIDOOMART Administrators review order logs, tracking milestones, chat history, payment verification records, and PIN status to issue a binding platform decision.',
        ],
      },
      {
        heading: '17. Account Restriction & Suspension',
        paragraphs: [
          'AIDOOMART may restrict, suspend, or terminate any buyer or seller account involved in fraud, chargeback abuse, repeated unfulfilled orders, policy violations, counterfeit listings, or regulatory risk.',
        ],
      },
      {
        heading: '18. Intellectual Property',
        paragraphs: [
          'The AIDOOMART name, branding, platform design, and software remain the property of AIDOOMART. Sellers retain ownership of their original business names, product photographs, and descriptions while granting AIDOOMART a non-exclusive license to display them across the marketplace.',
        ],
      },
      {
        heading: '19. Limitation of Liability',
        paragraphs: [
          'To the maximum extent permitted by law, AIDOOMART provides the marketplace platform on an "as available" basis and is not liable for indirect, incidental, or consequential damages arising from third-party seller inventory defects, courier delays outside our control, or external payment/telecom network outages.',
        ],
      },
      {
        heading: '20. Updates & Contact',
        paragraphs: [
          'AIDOOMART may update these Terms of Service as platform features and regulatory requirements evolve. Continued use after updates constitutes acceptance. Questions regarding these Terms may be directed through our Contact Us page.',
        ],
      },
    ],
  },

  'shipping-policy': {
    slug: 'shipping-policy',
    title: 'Shipping & Delivery Policy',
    subtitle: 'How independent sellers fulfill orders, offer pickup or courier dispatch, and support live tracking.',
    lastUpdated: 'December 2026',
    sections: [
      {
        heading: '1. Seller-Managed Fulfillment Model',
        paragraphs: [
          'Because AIDOOMART is a multi-vendor marketplace, every product is stocked, packed, and fulfilled directly by the approved independent seller from their stated operating city or business location—not from a central AIDOOMART warehouse.',
          'Each seller publishes their delivery and pickup notes on their storefront and product pages so buyers can review fulfillment coverage before purchasing.',
        ],
      },
      {
        heading: '2. Available Fulfillment Methods',
        paragraphs: [
          'At Checkout, buyers can select one of two fulfillment options supported by the platform:',
        ],
        bullets: [
          'Delivery: The seller arranges dispatch to the buyer’s supplied delivery address and landmark using their chosen local dispatch rider or regional courier.',
          'Seller Pickup: The buyer collects the order directly from the seller’s stated business or pickup location once the seller marks the order "Ready for Pickup".',
        ],
      },
      {
        heading: '3. Geographic Coverage & Multi-Seller Orders',
        paragraphs: [
          'Delivery availability and timelines vary by seller city/region (for example within Accra, Kumasi, Takoradi, or inter-city courier routes) and the buyer’s delivery destination.',
          'If a cart contains items from multiple sellers, each seller receives a separate order reference and arranges delivery or pickup independently.',
        ],
      },
      {
        heading: '4. Order Tracking, Courier Info & Live Rider Map',
        paragraphs: [
          'Every order receives a unique tracking code (such as AM-XXXX) accessible on the Track Order page without logging in, as well as inside the Buyer Dashboard.',
          'Sellers update fulfillment stages ("Order Placed", "Processing / Packing", "Ready for Pickup", "Dispatched / In Transit", "Out for Delivery", "Delivered (Awaiting Buyer Confirmation)", "Delivered / Completed") and can record the courier name, contact number, waybill reference, and estimated delivery note.',
          'When a seller dispatches an order with a local rider and shares the one-time Rider Trip link, buyers can watch real-time motorbike GPS movement and route progress on an interactive 3D map.',
        ],
      },
      {
        heading: '5. Handover Verification (6-Digit Delivery PIN)',
        paragraphs: [
          'Once payment is confirmed, buyers receive a private 6-digit Delivery PIN in their Order Details. Buyers may share this PIN with the seller or dispatch rider strictly upon physical inspection and handover of the parcel, or mark the order received directly inside their Buyer Dashboard.',
        ],
      },
      {
        heading: '6. Delays, Unreachable Buyers & Failed Deliveries',
        paragraphs: [
          'Buyers must provide an accurate telephone number and clear landmark address at Checkout. If a courier cannot reach the buyer or access the delivery point, the seller should document the attempt in order tracking and contact the buyer via telephone or in-app messaging to reschedule.',
          'AIDOOMART does not guarantee fixed same-day or nationwide delivery windows across all independent sellers, as dispatch times depend on seller preparation, distance, and courier availability.',
        ],
      },
      {
        heading: '7. Delivery Issues & Escalation',
        paragraphs: [
          'If an order has not arrived within the seller’s stated timeframe, arrives damaged, or contains incorrect items, buyers should immediately message the seller in Order Details and, where unresolved, submit a Refund Request or file an Administrator complaint referencing the Order Code.',
        ],
      },
    ],
  },

  'refund-policy': {
    slug: 'refund-policy',
    title: 'Refund, Return & Cancellation Policy',
    subtitle: 'Transparent rules for pre-dispatch cancellations, eligible refund reasons, seller review, and admin arbitration.',
    lastUpdated: 'December 2026',
    sections: [
      {
        heading: '1. Pre-Payment & Pre-Dispatch Cancellations',
        paragraphs: [
          'Before an order has been paid and confirmed, or where a seller has not yet packed or dispatched an item, buyers may cancel eligible unpaid orders or coordinate cancellation directly with the seller.',
          'Once an item has been dispatched or marked Out for Delivery, the order moves from simple cancellation to the post-payment refund and return review process.',
        ],
      },
      {
        heading: '2. Eligible Grounds for a Refund Request',
        paragraphs: [
          'Buyers with paid orders may submit a Refund Request from Buyer Order Details under one of the platform’s supported reason categories:',
        ],
        bullets: [
          'Item Not Received',
          'Damaged or Defective Item',
          'Wrong Item or Variation Delivered',
          'Missing Parts or Incomplete Order',
          'Quality Significantly Different from Listing',
          'Seller Cancelled / Out of Stock',
          'Duplicate or Overcharged Payment',
        ],
      },
      {
        heading: '3. Information Required to Submit a Claim',
        paragraphs: [
          'To prevent abuse and help sellers and administrators investigate accurately, buyers must select a valid reason category, provide a clear written explanation (at least 15 characters) describing the issue, and—for manually reconciled orders—supply return Mobile Money or bank account details.',
        ],
      },
      {
        heading: '4. Staged Refund Review & Arbitration Workflow',
        paragraphs: [
          'Every post-payment refund request follows a transparent, auditable staged workflow:',
        ],
        bullets: [
          'Stage 1 — Requested / Under Seller Review: The buyer submits the claim inside Order Details and the seller is notified immediately.',
          'Stage 2 — Seller Decision: The seller reviews order records, courier/waybill evidence, and buyer messages, then either Approves the refund or Disputes it with a written explanation.',
          'Stage 3 — Disputed / Under Admin Review: If a seller disputes the claim (or the buyer escalates an unresolved issue), an AIDOOMART Administrator reviews the full order history, chat logs, tracking events, and payment verification data.',
          'Stage 4 — Final Decision & Execution: If approved by the seller or ruled in the buyer’s favor by the Administrator, the refund is triggered back to the buyer’s original payment method via the payment gateway (or completed via verified manual transfer where applicable).',
        ],
      },
      {
        heading: '5. Item Return Expectations',
        paragraphs: [
          'For damaged, defective, or incorrect items where physical return is requested by the seller or Administrator during claim review, the item should be returned in its received condition with original packaging/accessories where reasonably possible before final settlement release.',
        ],
      },
      {
        heading: '6. Refund Settlement Timing & Limitations',
        paragraphs: [
          'AIDOOMART does not promise instant or unverified refunds. Refund processing speed depends on review completion and the settlement timelines of the integrated payment gateway, Mobile Money network, or issuing card bank.',
          'Claims submitted after delivery has been voluntarily confirmed with a Delivery PIN, or claims lacking factual basis upon investigation, may be declined by the Administrator with written reasoning logged in the audit trail.',
        ],
      },
    ],
  },

  'privacy-policy': {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    subtitle: 'How AIDOOMART collects, uses, protects, and retains buyer, seller, and transaction information.',
    lastUpdated: 'December 2026',
    sections: [
      {
        heading: '1. Information We Collect',
        paragraphs: [
          'AIDOOMART collects only the information necessary to operate a safe, verifiable multi-vendor marketplace:',
        ],
        bullets: [
          'Buyer Account Data: Full name, email address, optional telephone number, encrypted password hash, and sign-in preferences.',
          'Seller Account & Confidential KYC Data: Legal name, trading/business name, email, telephone number, physical operating address, GhanaPostGPS digital address, Ghana Card ID number and front/back scan, business photos, settlement account details (where configured), and supporting business registration documents uploaded for admin approval.',
          'Order & Fulfillment Data: Purchased product details, quantities, selected variations, delivery addresses/landmarks, phone numbers, tracking milestones, handover PIN status, and refund/complaint explanations.',
          'Technical & Session Data: Essential HTTP-only authentication session cookies, CSRF tokens, IP-based rate-limiting records for abuse prevention, and basic browser analytics where enabled.',
        ],
      },
      {
        heading: '2. How We Use Information',
        paragraphs: [
          'We use your information strictly to create and secure accounts, verify seller identity (KYC) and business eligibility (KYB), display approved storefronts, calculate order totals and commissions, coordinate delivery and live tracking, process payment verification and refunds, send transactional emails, prevent fraud/spam, and resolve marketplace disputes.',
        ],
      },
      {
        heading: '3. Sharing of Information',
        paragraphs: [
          'AIDOOMART never sells personal data, Ghana Card ID numbers, or identification scans to third parties. Information is shared strictly on a need-to-know operational basis:',
        ],
        bullets: [
          'Between Buyer and Seller: When an order is placed, the seller receives the buyer’s name, phone number, and delivery/pickup instructions strictly to fulfill that order, while buyers see approved seller business contact details. Seller Ghana Card scans and ID numbers are NEVER shown to buyers or published anywhere on the platform.',
          'Payment & Email Service Providers: Relevant transaction details are transmitted securely to our integrated payment gateway and transactional email provider (Brevo) to verify payments and send order/security alerts.',
          'Public Customer Feedback: Genuine product reviews displayed on product pages or the public Customer Feedback page only show first name and last initial (never buyer email addresses or telephone numbers).',
          'Legal & Fraud Compliance: Verified identity records may be reviewed strictly by authorized AIDOOMART Administrators or disclosed only when lawfully required by regulatory authority, chargeback investigation, or court order.',
        ],
      },
      {
        heading: '4. Confidentiality & Security of Ghana Card & Verification Documents',
        paragraphs: [
          'Passwords are stored using strong cryptographic hashing, sessions rely on HTTP-only cookies with CSRF protection, and all traffic is encrypted over HTTPS/SSL.',
          'Seller Ghana Card photographs, Ghana Card ID numbers, and business registration documents are stored in private, non-public storage outside public web directories. Access is restricted strictly to authenticated AIDOOMART Administrators solely for Know-Your-Customer (KYC) verification, buyer safety, and payment-gateway fraud/chargeback traceability. Live public order tracking also masks exact drop-off GPS coordinates from unauthorized visitors.',
        ],
      },
      {
        heading: '5. Data Retention & Account Deletion',
        paragraphs: [
          'Account records, order invoices, payment references, refund histories, and audit logs are retained for as long as your account remains active and as reasonably required for dispute resolution, accounting, fraud prevention, and statutory obligations.',
          'You may permanently delete your account directly inside the app at any time by opening your Buyer Dashboard or Seller Dashboard, navigating to Account Settings / Business Profile, and using the Delete Account section (once all active orders are completed or cancelled). Upon deletion, your personal profile, login credentials, sessions, notifications, and saved wishlist are erased or anonymized immediately, while anonymized transaction receipts are retained strictly where legally required.',
        ],
      },
      {
        heading: '6. Community Safety, Reporting & Your Privacy Rights (Act 843)',
        paragraphs: [
          'Guided by the principles of Ghana’s Data Protection Act, 2012 (Act 843), you may request access to, correction of, or deletion/closure of your personal account data by using the in-app Delete Account control or contacting the AIDOOMART Administrator via our Contact Us page or published support email.',
          'If you notice an abusive, fraudulent, spam, or privacy-violating product review or comment, use the Report button displayed on that review to alert our moderation team for review and removal.',
        ],
      },
      {
        heading: '7. Cookies & Local Storage',
        paragraphs: [
          'AIDOOMART uses essential cookies strictly needed for secure sign-in, session protection, and shopping cart functionality. Optional analytics cookies (Google Analytics) are only activated if you choose Accept Analytics in the cookie preferences banner.',
        ],
      },
    ],
  },

  'seller-policy': {
    slug: 'seller-policy',
    title: 'Seller Policy & Commission Schedule',
    subtitle: 'KYC verification requirements, Ghana Card confidentiality, listing rules, 10% platform commission, and settlement standards.',
    lastUpdated: 'December 2026',
    sections: [
      {
        heading: '1. Seller Eligibility, Ghana Card KYC & Mandatory Approval',
        paragraphs: [
          'Businesses and independent merchants wishing to sell on AIDOOMART must complete seller registration, verify their email, accept the Seller Platform Agreement, and pass Administrator KYC/KYB verification before publishing products.',
          'To protect buyers and uphold payment-gateway compliance standards, sellers must provide truthful legal/trading details, an accurate physical operating address and GhanaPostGPS digital address, contact phone number, valid Government-issued identification (Ghana Card ID number and clear front/back scan), and any applicable business registration certificates.',
          'All seller Ghana Card details and verification files are kept strictly confidential in private administrator-only storage in line with our Privacy Policy and Ghana’s Data Protection Act, 2012 (Act 843).',
        ],
      },
      {
        heading: '2. Product Authenticity & Prohibited Listings',
        paragraphs: [
          'Sellers must own or have lawful authorization to sell every listed item, supply truthful photos and prices in GHS, maintain accurate stock levels, avoid duplicate spam listings, and comply with prohibited-item restrictions.',
        ],
      },
      {
        heading: '3. 10% Commission & Split-Payment Settlement',
        paragraphs: [
          'AIDOOMART charges a flat 10% platform commission on completed product sales. On an order of GHS 100.00, AIDOOMART retains GHS 10.00 (10%) and GHS 90.00 (90%) is allocated to the seller before any applicable provider settlement or payout charges.',
          'Where online split-payment subaccounts are active, the verified settlement account (matching the seller’s Ghana Card legal name or registered business name) receives its 90% share automatically through the payment gateway settlement cycle.',
        ],
      },
      {
        heading: '4. Order Fulfillment, Tracking & Buyer Support',
        paragraphs: [
          'Sellers are responsible for timely packing, Courier/Pickup coordination, accurate order status updates, optional Rider GPS trip sharing, 6-digit handover PIN verification where used, and courteous responses to buyer inquiries and complaints.',
        ],
      },
      {
        heading: '5. Refunds, Disputes & Enforcement',
        paragraphs: [
          'Sellers must review refund claims fairly within the platform workflow. Failure to fulfill paid orders, identity misrepresentation, repeated buyer disputes, or policy violations can result in listing takedowns, temporary restrictions, or permanent account suspension.',
        ],
      },
    ],
  },
};

export const CMS_POLICY_SLUGS = Object.keys(DEFAULT_POLICIES) as Array<keyof typeof DEFAULT_POLICIES>;
