import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { trackPageView } from './lib/analytics';
import { CartProvider } from './context/CartContext';
import { NotificationsProvider } from './context/NotificationsContext';
import { WishlistProvider } from './context/WishlistContext';
import { Navbar } from './components/Navbar';
import { CartDrawer } from './components/CartDrawer';
import { Footer } from './components/Footer';
import { NotificationPopups } from './components/NotificationPopups';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CookieBanner } from './components/CookieBanner';
import { WifiOff } from 'lucide-react';
import { HomePage } from './pages/HomePage';
import { ShopPage } from './pages/ShopPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { SellerStorefrontPage } from './pages/SellerStorefrontPage';
import { SellersPage } from './pages/SellersPage';
import { AuthPages } from './pages/AuthPages';
import { CheckoutPage } from './pages/CheckoutPage';
import { BuyerDashboard } from './pages/BuyerDashboard';
import { BuyerOrderDetailPage } from './pages/BuyerOrderDetailPage';
import { SellerDashboard } from './pages/SellerDashboard';
import { AdminDashboard } from './pages/AdminDashboard';
import { TrackOrderPage } from './pages/TrackOrderPage';
import { RiderTripPage } from './pages/RiderTripPage';
import { AboutPage } from './pages/AboutPage';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { FaqPage } from './pages/FaqPage';
import { CustomerFeedbackPage } from './pages/CustomerFeedbackPage';
import { ContactPage } from './pages/ContactPage';
import { PolicyPage } from './pages/PolicyPage';

const ROUTE_META: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'AIDOOMART — Multi-Vendor Online Marketplace',
    description:
      'AIDOOMART connects buyers with admin-approved independent sellers across Ghana, offering online checkout, order tracking, and verified customer reviews.',
  },
  '/about': {
    title: 'About AIDOOMART — Multi-Vendor Marketplace',
    description:
      'Learn what AIDOOMART is, how our multi-vendor marketplace empowers independent businesses and buyers, and our commitment to trust and transparency.',
  },
  '/how-it-works': {
    title: 'How It Works — AIDOOMART Buyer & Seller Guide',
    description:
      'Step-by-step guide to buying products, applying for seller verification, selling with a 10% platform fee, and tracking deliveries on AIDOOMART.',
  },
  '/faq': {
    title: 'Frequently Asked Questions — AIDOOMART',
    description:
      'Answers to common buyer, seller, verification, 10% commission, order tracking, payment, and refund questions on AIDOOMART.',
  },
  '/customer-feedback': {
    title: 'Customer Feedback & Verified Reviews — AIDOOMART',
    description:
      'Explore genuine reviews submitted by buyers after completed purchases across approved sellers on AIDOOMART.',
  },
  '/feedback': {
    title: 'Customer Feedback & Verified Reviews — AIDOOMART',
    description:
      'Explore genuine reviews submitted by buyers after completed purchases across approved sellers on AIDOOMART.',
  },
  '/contact': {
    title: 'Contact AIDOOMART — Customer Support',
    description:
      'Reach AIDOOMART marketplace administration and customer support by phone, email, WhatsApp, or online inquiry form.',
  },
  '/terms': {
    title: 'Terms of Service — AIDOOMART',
    description:
      'Official Terms of Service governing buyer accounts, seller approval, marketplace transactions, 10% commission, and platform rules on AIDOOMART.',
  },
  '/shipping-policy': {
    title: 'Shipping & Delivery Policy — AIDOOMART',
    description:
      'Understand seller dispatch responsibilities, delivery timelines, courier tracking, handover PIN confirmation, and delayed order support on AIDOOMART.',
  },
  '/refund-policy': {
    title: 'Refund & Returns Policy — AIDOOMART',
    description:
      'Read AIDOOMART refund eligibility criteria, return claim steps, seller review, and administrator dispute resolution stages.',
  },
  '/privacy-policy': {
    title: 'Privacy Policy — AIDOOMART',
    description:
      'How AIDOOMART collects, protects, and uses buyer and seller account information, order records, and security controls.',
  },
  '/seller-policy': {
    title: 'Seller Policy & 10% Commission Terms — AIDOOMART',
    description:
      'Seller eligibility, administrator approval, authentic listing rules, order fulfillment duties, and the 10% marketplace commission structure.',
  },
  '/shop': {
    title: 'Shop All Products — AIDOOMART',
    description: 'Browse verified products from admin-approved sellers on AIDOOMART.',
  },
  '/sellers': {
    title: 'Approved Independent Sellers — AIDOOMART',
    description: 'Discover vetted storefronts and independent businesses selling on AIDOOMART.',
  },
  '/categories': {
    title: 'Product Categories — AIDOOMART',
    description: 'Explore product categories published by approved AIDOOMART sellers.',
  },
  '/track-order': {
    title: 'Track Your Order — AIDOOMART',
    description: 'Check live delivery status and order progress using your AIDOOMART order reference.',
  },
};

function AppShell() {
  const { settings } = useAuth();
  const [locationUrl, setLocationUrl] = useState(() => window.location.pathname + window.location.search);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  useEffect(() => {
    const onPop = () => {
      setLocationUrl(window.location.pathname + window.location.search);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    trackPageView(locationUrl);
  }, [locationUrl, settings.gaMeasurementId]);

  const navigate = useCallback((to: string) => {
    const [pathOnly] = to.split('#');
    window.history.pushState({}, '', to);
    setLocationUrl(pathOnly || '/');
    if (!to.includes('#')) {
      window.scrollTo(0, 0);
    }
  }, []);

  const urlObj = new URL(locationUrl, 'http://localhost');
  const pathname = urlObj.pathname;
  const searchParams = urlObj.searchParams;

  useEffect(() => {
    const meta = ROUTE_META[pathname] || {
      title: 'AIDOOMART — Multi-Vendor Online Marketplace',
      description:
        'AIDOOMART connects buyers with verified independent sellers across clothing, electronics, watches, shoes, sneakers, and accessories.',
    };
    document.title = meta.title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) descEl.setAttribute('content', meta.description);
    const ogTitleEl = document.querySelector('meta[property="og:title"]');
    if (ogTitleEl) ogTitleEl.setAttribute('content', meta.title);
    const ogDescEl = document.querySelector('meta[property="og:description"]');
    if (ogDescEl) ogDescEl.setAttribute('content', meta.description);

    let robotsEl = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (pathname === '/myaidoo') {
      if (!robotsEl) {
        robotsEl = document.createElement('meta');
        robotsEl.name = 'robots';
        document.head.appendChild(robotsEl);
      }
      robotsEl.content = 'noindex, nofollow';
    } else if (robotsEl) {
      robotsEl.content = 'index, follow';
    }
  }, [pathname]);

  const renderRoute = () => {
    if (pathname === '/' || pathname === '') {
      return <HomePage onNavigate={navigate} />;
    }
    if (pathname === '/about') {
      return <AboutPage onNavigate={navigate} />;
    }
    if (pathname === '/how-it-works') {
      return <HowItWorksPage onNavigate={navigate} />;
    }
    if (pathname === '/faq') {
      return <FaqPage onNavigate={navigate} />;
    }
    if (pathname === '/customer-feedback' || pathname === '/feedback') {
      return <CustomerFeedbackPage onNavigate={navigate} />;
    }
    if (pathname === '/contact') {
      return <ContactPage onNavigate={navigate} />;
    }
    if (
      pathname === '/terms' ||
      pathname === '/shipping-policy' ||
      pathname === '/refund-policy' ||
      pathname === '/privacy-policy' ||
      pathname === '/seller-policy'
    ) {
      return (
        <PolicyPage
          slug={
            pathname.slice(1) as
              | 'terms'
              | 'shipping-policy'
              | 'refund-policy'
              | 'privacy-policy'
              | 'seller-policy'
          }
          onNavigate={navigate}
        />
      );
    }
    if (pathname === '/shop') {
      return (
        <ShopPage
          initialCategory={searchParams.get('category') || ''}
          initialQuery={searchParams.get('q') || ''}
          onNavigate={navigate}
        />
      );
    }
    if (pathname === '/categories') {
      return <CategoriesPage onNavigate={navigate} />;
    }
    if (pathname.startsWith('/product/')) {
      const id = Number(pathname.replace('/product/', ''));
      return <ProductDetailPage productId={id} onNavigate={navigate} />;
    }
    if (pathname === '/sellers') {
      return <SellersPage onNavigate={navigate} />;
    }
    if (pathname.startsWith('/seller/')) {
      const id = Number(pathname.replace('/seller/', ''));
      return <SellerStorefrontPage sellerUserId={id} onNavigate={navigate} />;
    }
    if (pathname === '/checkout') {
      return <CheckoutPage onNavigate={navigate} />;
    }
    if (pathname === '/login') {
      return <AuthPages mode="login" initialQuery={searchParams} onNavigate={navigate} />;
    }
    if (pathname === '/register') {
      return <AuthPages mode="register" initialQuery={searchParams} onNavigate={navigate} />;
    }
    if (pathname === '/verify-email') {
      return <AuthPages mode="verify-email" initialQuery={searchParams} onNavigate={navigate} />;
    }
    if (pathname === '/reset-password') {
      return <AuthPages mode="reset-password" initialQuery={searchParams} onNavigate={navigate} />;
    }
    if (pathname === '/track-order' || pathname === '/track') {
      return <TrackOrderPage initialQuery={searchParams} onNavigate={navigate} />;
    }
    if (pathname === '/rider-track') {
      return <RiderTripPage initialQuery={searchParams} onNavigate={navigate} />;
    }
    if (pathname.startsWith('/buyer-dashboard/orders/')) {
      const id = Number(pathname.replace('/buyer-dashboard/orders/', ''));
      return <BuyerOrderDetailPage orderId={id} onNavigate={navigate} />;
    }
    if (pathname === '/buyer-dashboard') {
      const qOrder = searchParams.get('order');
      const qTab = searchParams.get('tab');
      if (qOrder && (!qTab || qTab === 'orders')) {
        return <BuyerOrderDetailPage orderId={Number(qOrder)} onNavigate={navigate} />;
      }
      return <BuyerDashboard initialQuery={searchParams} onNavigate={navigate} />;
    }
    if (pathname === '/seller-dashboard') {
      return <SellerDashboard initialQuery={searchParams} onNavigate={navigate} />;
    }
    if (pathname === '/myaidoo') {
      return <AdminDashboard initialQuery={searchParams} />;
    }

    return <HomePage onNavigate={navigate} />;
  };

  return (
    <div className="min-h-screen w-full min-w-0 flex flex-col bg-slate-50 text-slate-900 overflow-x-clip">
      <Navbar currentPath={pathname} onNavigate={navigate} />
      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          className="bg-amber-600 text-white text-xs sm:text-sm font-medium px-4 py-2 flex items-center justify-center gap-2 text-center"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>You are offline. Saved cart items stay safe — reconnect to complete orders.</span>
        </div>
      )}
      <NotificationPopups onNavigate={navigate} />
      <CartDrawer onNavigate={navigate} />
      <main className="flex-1 w-full min-w-0 overflow-x-clip">
        <ErrorBoundary resetKey={pathname} onGoHome={() => navigate('/')}>
          {renderRoute()}
        </ErrorBoundary>
      </main>
      <Footer onNavigate={navigate} />
      <CookieBanner onNavigate={navigate} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <WishlistProvider>
          <NotificationsProvider>
            <AppShell />
          </NotificationsProvider>
        </WishlistProvider>
      </CartProvider>
    </AuthProvider>
  );
}
