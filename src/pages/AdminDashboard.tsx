import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Eye,
  FileText,
  KeyRound,
  Lock,
  Mail,
  Megaphone,
  MessageSquareWarning,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { configureAnalytics } from '../lib/analytics';
import { useAuth } from '../context/AuthContext';
import type {
  AdminContactSubmission,
  AdminReviewModeration,
  AuthUser,
  FaqEntry,
  PolicyDocument,
  RefundRequest,
} from '../types/marketplace';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { SafeAssetImage } from '../components/SafeAssetImage';
import { AdminContentManager } from '../components/AdminContentManager';
import {
  AdminPlatformCampaignsPanel,
  type PlatformCampaignItem,
} from '../components/AdminPlatformCampaignsPanel';
import { AdminOversightPanel } from '../components/AdminOversightPanel';
import { getFirstName, useLoginGreeting } from '../utils/greeting';

type AdminTab =
  | 'overview'
  | 'sellers'
  | 'users'
  | 'products'
  | 'promotions'
  | 'orders'
  | 'refunds'
  | 'complaints'
  | 'content'
  | 'oversight';

type SellerFilter = 'all' | 'needs_review' | 'approved' | 'other';

interface AdminDashboardProps {
  initialQuery?: URLSearchParams;
}

const VALID_TABS: AdminTab[] = [
  'overview',
  'sellers',
  'users',
  'products',
  'promotions',
  'orders',
  'refunds',
  'complaints',
  'content',
  'oversight',
];

function getStatusBadgeClasses(status: string): string {
  if (status === 'Approved') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'Pending Review') return 'bg-orange-50 text-[#F97316] border-orange-200';
  if (status === 'Draft') return 'bg-slate-100 text-slate-700 border-slate-300';
  if (status === 'Additional Information Required') {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  return 'bg-red-50 text-red-700 border-red-200';
}

export function AdminDashboard({ initialQuery }: AdminDashboardProps) {
  const { user, setAuthenticatedUser, refreshUser } = useAuth();
  const { greeting } = useLoginGreeting(user);
  const [tab, setTab] = useState<AdminTab>(() => {
    const q = initialQuery?.get('tab') as AdminTab | null;
    return q && VALID_TABS.includes(q) ? q : 'overview';
  });
  const [sellerFilter, setSellerFilter] = useState<SellerFilter>('all');

  // Private Admin Login Gate state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  // Data state
  const [overview, setOverview] = useState<any>(null);
  const [sellers, setSellers] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [productsList, setProductsList] = useState<any[]>([]);
  const [categoriesList, setCategoriesList] = useState<any[]>([]);
  const [promotionsList, setPromotionsList] = useState<any[]>([]);
  const [platformCampaigns, setPlatformCampaigns] = useState<PlatformCampaignItem[]>([]);
  const [ordersList, setOrdersList] = useState<any[]>([]);
  const [complaintsList, setComplaintsList] = useState<any[]>([]);
  const [refundsList, setRefundsList] = useState<RefundRequest[]>([]);
  const [cmsContent, setCmsContent] = useState<{
    faqs: FaqEntry[];
    contactSubmissions: AdminContactSubmission[];
    reviewsModeration: AdminReviewModeration[];
    policies: PolicyDocument[];
    siteInfo: {
      contactName: string;
      email: string;
      phone: string;
      whatsappDisplay: string;
      supportHours: string;
      operatingRegion: string;
      publicGatewayNotice: string;
    };
  } | null>(null);
  const [adminRefundNotes, setAdminRefundNotes] = useState<Record<number, string>>({});
  const [adminManualRefs, setAdminManualRefs] = useState<Record<number, string>>({});
  const [busyAdminRefundId, setBusyAdminRefundId] = useState<number | null>(null);
  const [orderSearch, setOrderSearch] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryDesc, setNewCategoryDesc] = useState('');

  const [loadingData, setLoadingData] = useState(false);
  const [savingSellerId, setSavingSellerId] = useState<number | null>(null);
  const [sellerFeedback, setSellerFeedback] = useState<
    Record<number, { ok: boolean; text: string }>
  >({});
  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [gaMeasurementIdInput, setGaMeasurementIdInput] = useState('');
  const [savingGaSetting, setSavingGaSetting] = useState(false);

  // Prohibited & duplicate product guard state
  const [prohibitedKeywordsInput, setProhibitedKeywordsInput] = useState('');
  const [prohibitedAutoAction, setProhibitedAutoAction] = useState<'block' | 'flag'>('block');
  const [autoRemoveDuplicates, setAutoRemoveDuplicates] = useState(true);
  const [savingModerationSettings, setSavingModerationSettings] = useState(false);
  const [scanningDuplicates, setScanningDuplicates] = useState(false);
  const [duplicateScanSummary, setDuplicateScanSummary] = useState('');
  const [productModFilter, setProductModFilter] = useState<
    'all' | 'moderated' | 'prohibited' | 'duplicates'
  >('all');
  const [productReasonInputs, setProductReasonInputs] = useState<Record<number, string>>({});
  const [busyProductId, setBusyProductId] = useState<number | null>(null);
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<number | null>(null);

  // Main Administrator team management state
  const [createAdminForm, setCreateAdminForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
  });
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [resetPwAdminId, setResetPwAdminId] = useState<number | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [resettingAdminPw, setResettingAdminPw] = useState(false);
  const [busyAdminId, setBusyAdminId] = useState<number | null>(null);
  const [confirmRevokeAdminId, setConfirmRevokeAdminId] = useState<number | null>(null);
  const [mainAdminHasPassword, setMainAdminHasPassword] = useState(true);
  const [mainPwForm, setMainPwForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [savingMainPw, setSavingMainPw] = useState(false);

  // Seller review state per profileId
  const [reviewForms, setReviewForms] = useState<
    Record<
      number,
      {
        applicationStatus: string;
        verifiedBadge: boolean;
        physicalInspectionConducted: boolean;
        physicalInspectionDate: string;
        physicalInspectionNotes: string;
        adminFeedback: string;
      }
    >
  >({});

  useEffect(() => {
    const q = initialQuery?.get('tab') as AdminTab | null;
    if (q && VALID_TABS.includes(q)) {
      if (q === 'oversight' && !user?.isMainAdmin) {
        setTab('overview');
      } else {
        setTab(q);
      }
    }
  }, [initialQuery?.toString(), user?.isMainAdmin]);

  const showSuccess = (msg: string) => {
    setErrorBanner('');
    setStatusBanner(msg);
  };

  const showError = (msg: string) => {
    setStatusBanner('');
    setErrorBanner(msg);
  };

  const loadAdminData = async (options: { preserveBanner?: boolean } = {}) => {
    setLoadingData(true);
    try {
      const qs = orderSearch.trim() ? `?ref=${encodeURIComponent(orderSearch.trim())}` : '';
      const [boot, contentRes] = await Promise.all([
        apiRequest<{
          overview: any;
          sellers: any[];
          users: any[];
          products: any[];
          categories: any[];
          promotions: any[];
          platformCampaigns?: PlatformCampaignItem[];
          orders: any[];
          complaints: any[];
          refunds?: RefundRequest[];
          mainAdminHasPassword?: boolean;
        }>(`/api/admin/bootstrap${qs}`),
        apiRequest<{
          faqs: FaqEntry[];
          contactSubmissions: AdminContactSubmission[];
          reviewsModeration: AdminReviewModeration[];
          policies: PolicyDocument[];
          siteInfo: {
            contactName: string;
            email: string;
            phone: string;
            whatsappDisplay: string;
            supportHours: string;
            operatingRegion: string;
            publicGatewayNotice: string;
          };
        }>('/api/admin/content').catch(() => null),
      ]);

      setOverview(boot.overview || null);
      if (contentRes) {
        setCmsContent(contentRes);
      }
      if (boot.overview?.settings) {
        setGaMeasurementIdInput(boot.overview.settings.gaMeasurementId || '');
        setProhibitedKeywordsInput(boot.overview.settings.prohibitedKeywordsText || '');
        setProhibitedAutoAction(
          boot.overview.settings.prohibitedAutoAction === 'flag' ? 'flag' : 'block'
        );
        setAutoRemoveDuplicates(boot.overview.settings.autoRemoveDuplicates !== false);
      }
      const sellerRows = boot.sellers || [];
      setSellers(sellerRows);
      const initForms: typeof reviewForms = {};
      for (const s of sellerRows) {
        initForms[s.id] = {
          applicationStatus: s.applicationStatus || 'Pending Review',
          verifiedBadge: Boolean(s.verifiedBadge),
          physicalInspectionConducted: Boolean(s.physicalInspectionConducted),
          physicalInspectionDate: s.physicalInspectionDate || new Date().toISOString().slice(0, 10),
          physicalInspectionNotes: s.physicalInspectionNotes || '',
          adminFeedback: s.adminFeedback || '',
        };
      }
      setReviewForms(initForms);
      setUsersList(boot.users || []);
      setProductsList(boot.products || []);
      setCategoriesList(boot.categories || []);
      setPromotionsList(boot.promotions || []);
      setPlatformCampaigns(boot.platformCampaigns || []);
      setOrdersList(boot.orders || []);
      setComplaintsList(boot.complaints || []);
      setRefundsList(boot.refunds || []);
      if (typeof boot.mainAdminHasPassword === 'boolean') {
        setMainAdminHasPassword(boot.mainAdminHasPassword);
      }
    } catch (err: any) {
      if (!options.preserveBanner) {
        showError(err?.message || 'Unable to load admin records. Tap Refresh Data to try again.');
      }
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'admin') {
      loadAdminData();
    }
  }, [user?.id, user?.role]);

  const handleSellerDecision = async (
    seller: any,
    overrides?: Partial<{ applicationStatus: string; verifiedBadge: boolean }>
  ) => {
    const currentForm = reviewForms[seller.id] || {
      applicationStatus: seller.applicationStatus || 'Pending Review',
      verifiedBadge: Boolean(seller.verifiedBadge),
      physicalInspectionConducted: Boolean(seller.physicalInspectionConducted),
      physicalInspectionDate: seller.physicalInspectionDate || new Date().toISOString().slice(0, 10),
      physicalInspectionNotes: seller.physicalInspectionNotes || '',
      adminFeedback: seller.adminFeedback || '',
    };

    const payload = {
      ...currentForm,
      ...overrides,
    };

    setSavingSellerId(seller.id);
    setErrorBanner('');
    setStatusBanner('');
    setSellerFeedback((prev) => {
      const next = { ...prev };
      delete next[seller.id];
      return next;
    });

    try {
      const res = await apiRequest<{
        message: string;
        applicationStatus: string;
        verifiedBadge: boolean;
        emailDelivered?: boolean;
      }>(`/api/admin/sellers/${seller.id}/review`, {
        method: 'POST',
        body: payload,
      });
      const finalStatus = res.applicationStatus || payload.applicationStatus;
      const finalBadge = Boolean(
        res.verifiedBadge !== undefined ? res.verifiedBadge : payload.verifiedBadge && finalStatus === 'Approved'
      );
      const emailNote = res.emailDelivered
        ? ' Seller notified by email & dashboard.'
        : ' Seller notified in dashboard.';
      const successText = `Updated ${seller.businessName} to ${finalStatus}${
        finalBadge ? ' (Verified Badge Granted)' : ''
      }.${emailNote}`;

      setSellers((prev) =>
        prev.map((item) =>
          item.id === seller.id
            ? {
                ...item,
                applicationStatus: finalStatus,
                verifiedBadge: finalBadge,
                physicalInspectionConducted: payload.physicalInspectionConducted,
                physicalInspectionDate: payload.physicalInspectionDate,
                physicalInspectionNotes: payload.physicalInspectionNotes,
                adminFeedback: payload.adminFeedback,
              }
            : item
        )
      );
      setReviewForms((prev) => ({
        ...prev,
        [seller.id]: {
          ...payload,
          applicationStatus: finalStatus,
          verifiedBadge: finalBadge,
        },
      }));
      setSellerFeedback((prev) => ({ ...prev, [seller.id]: { ok: true, text: successText } }));
      showSuccess(successText);
      await loadAdminData({ preserveBanner: true });
    } catch (err: any) {
      const errText = err?.message || `Could not update ${seller.businessName}. Please try again.`;
      setSellerFeedback((prev) => ({ ...prev, [seller.id]: { ok: false, text: errText } }));
      showError(errText);
    } finally {
      setSavingSellerId(null);
    }
  };

  const handleAdminRefundDecision = async (
    refundId: number,
    decision: 'mark_review' | 'approve' | 'reject' | 'complete_manual'
  ) => {
    const adminDecisionNote = (adminRefundNotes[refundId] || '').trim();
    const manualRefundReference = (adminManualRefs[refundId] || '').trim();
    if ((decision === 'approve' || decision === 'reject') && adminDecisionNote.length < 10) {
      showError('Please provide an admin decision note (at least 10 characters) explaining your ruling.');
      return;
    }
    setBusyAdminRefundId(refundId);
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/refunds/${refundId}/decide`, {
        method: 'POST',
        body: { decision, adminDecisionNote, manualRefundReference },
      });
      showSuccess(res.message);
      await loadAdminData({ preserveBanner: true });
    } catch (err: any) {
      showError(err?.message || 'Could not record refund arbitration decision.');
    } finally {
      setBusyAdminRefundId(null);
    }
  };

  const handleAdminSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    try {
      const data = await apiRequest<{ user: AuthUser; csrfToken: string }>('/api/auth/login', {
        method: 'POST',
        body: { email: loginEmail, password: loginPassword },
      });
      if (data.user.role !== 'admin') {
        setLoginError('This portal is restricted to authorised administrators.');
        return;
      }
      setAuthenticatedUser(data.user, data.csrfToken);
    } catch (err: any) {
      setLoginError(err.message || 'Authentication failed.');
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingAdmin(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/admins', {
        method: 'POST',
        body: {
          fullName: createAdminForm.fullName,
          email: createAdminForm.email,
          phone: createAdminForm.phone,
          password: createAdminForm.password,
        },
      });
      setCreateAdminForm({ fullName: '', email: '', phone: '', password: '' });
      await loadAdminData({ preserveBanner: true });
      showSuccess(res.message);
    } catch (err: any) {
      showError(err?.message || 'Could not create delegated administrator account.');
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleResetAdminPassword = async (adminId: number) => {
    if (!resetPwValue) {
      showError('Enter a strong new password first.');
      return;
    }
    setResettingAdminPw(true);
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/admins/${adminId}/reset-password`, {
        method: 'POST',
        body: { newPassword: resetPwValue },
      });
      setResetPwAdminId(null);
      setResetPwValue('');
      await loadAdminData({ preserveBanner: true });
      showSuccess(res.message);
    } catch (err: any) {
      showError(err?.message || 'Could not reset administrator password.');
    } finally {
      setResettingAdminPw(false);
    }
  };

  const handleToggleAdminStatus = async (adminAccount: any) => {
    const nextStatus = adminAccount.accountStatus === 'Suspended' ? 'Active' : 'Suspended';
    setBusyAdminId(adminAccount.id);
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/users/${adminAccount.id}/status`, {
        method: 'PATCH',
        body: { accountStatus: nextStatus },
      });
      await loadAdminData({ preserveBanner: true });
      showSuccess(res.message);
    } catch (err: any) {
      showError(err?.message || 'Could not update administrator status.');
    } finally {
      setBusyAdminId(null);
    }
  };

  const handleRevokeAdmin = async (adminId: number) => {
    setBusyAdminId(adminId);
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/admins/${adminId}`, {
        method: 'DELETE',
      });
      setConfirmRevokeAdminId(null);
      setResetPwAdminId(null);
      setResetPwValue('');
      await loadAdminData({ preserveBanner: true });
      showSuccess(res.message);
    } catch (err: any) {
      showError(err?.message || 'Could not revoke administrator access.');
    } finally {
      setBusyAdminId(null);
    }
  };

  const handleSaveMainAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mainPwForm.newPassword !== mainPwForm.confirmPassword) {
      showError('New password and confirmation do not match.');
      return;
    }
    setSavingMainPw(true);
    try {
      const res = await apiRequest<{ message: string; mainAdminHasPassword?: boolean }>(
        '/api/admin/account/password',
        {
          method: 'POST',
          body: {
            currentPassword: mainPwForm.currentPassword,
            newPassword: mainPwForm.newPassword,
          },
        }
      );
      setMainPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      if (typeof res.mainAdminHasPassword === 'boolean') {
        setMainAdminHasPassword(res.mainAdminHasPassword);
      }
      await loadAdminData({ preserveBanner: true });
      showSuccess(res.message);
    } catch (err: any) {
      showError(err?.message || 'Could not update Main Administrator password.');
    } finally {
      setSavingMainPw(false);
    }
  };

  if (!user || user.role !== 'admin') {
    return (
      <div className="max-w-md mx-auto px-3 sm:px-4 py-10 sm:py-16">
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-5 shadow-sm">
          <div className="flex items-center gap-3">
            <Lock className="w-6 h-6 text-[#F97316]" />
            <div>
              <h1 className="font-display text-xl font-bold text-[#0B1F3A]">
                Administrator Access
              </h1>
              <p className="text-xs text-slate-500">
                Private marketplace administration portal.
              </p>
            </div>
          </div>
          <form onSubmit={handleAdminSignIn} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Administrator Email
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            {loginError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 p-3 rounded-lg">
                {loginError}
              </p>
            )}
            <button
              type="submit"
              className="w-full min-h-[42px] py-2.5 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white text-sm font-semibold"
            >
              Sign In as Administrator
            </button>
          </form>
        </div>
      </div>
    );
  }

  const awaitingApprovalCount = sellers.filter((s) =>
    ['Pending Review', 'Additional Information Required', 'Draft'].includes(s.applicationStatus)
  ).length;

  const filteredSellers = sellers.filter((s) => {
    if (sellerFilter === 'needs_review') {
      return ['Pending Review', 'Additional Information Required', 'Draft'].includes(
        s.applicationStatus
      );
    }
    if (sellerFilter === 'approved') {
      return s.applicationStatus === 'Approved';
    }
    if (sellerFilter === 'other') {
      return ['Rejected', 'Suspended'].includes(s.applicationStatus);
    }
    return true;
  });

  const openRefundsCount = refundsList.filter(
    (r) => !['Refunded', 'Admin Rejected', 'Cancelled'].includes(r.stage)
  ).length;

  const sortedRefunds = [...refundsList].sort((a, b) => {
    const rank = (stage: string) => {
      if (stage === 'Disputed') return 0;
      if (stage === 'Under Admin Review') return 1;
      if (stage === 'Seller Approved') return 2;
      if (stage === 'Requested' || stage === 'Under Seller Review') return 3;
      if (stage === 'Processing Paystack Refund' || stage === 'Admin Approved') return 4;
      return 5;
    };
    return rank(a.stage) - rank(b.stage);
  });

  const newContactsCount = (cmsContent?.contactSubmissions || []).filter((c) => c.status === 'New').length;

  const tabs: Array<{ id: AdminTab; label: string; badge?: number; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview & Logs', icon: <BarChart3 className="w-4 h-4" /> },
    {
      id: 'sellers',
      label: 'Seller Verification',
      badge: awaitingApprovalCount,
      icon: <ShieldCheck className="w-4 h-4" />,
    },
    { id: 'users', label: 'Accounts', icon: <Users className="w-4 h-4" /> },
    { id: 'products', label: 'Products & Categories', icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'promotions', label: 'Promotions', icon: <Megaphone className="w-4 h-4" /> },
    { id: 'orders', label: 'Orders & Payments', icon: <Package className="w-4 h-4" /> },
    {
      id: 'refunds',
      label: 'Refund Arbitration',
      badge: openRefundsCount,
      icon: <RotateCcw className="w-4 h-4" />,
    },
    { id: 'complaints', label: 'Complaints', icon: <MessageSquareWarning className="w-4 h-4" /> },
    {
      id: 'content',
      label: 'Content & Policies',
      badge: newContactsCount,
      icon: <FileText className="w-4 h-4" />,
    },
    ...(user.isMainAdmin
      ? [
          {
            id: 'oversight' as AdminTab,
            label: 'Admin Activity',
            icon: <Eye className="w-4 h-4" />,
          },
        ]
      : []),
  ];

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
      <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A]">
              AIDOOMART Private Admin Dashboard
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded text-[11px] font-bold border ${
                user.isMainAdmin
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {user.isMainAdmin ? 'Main Administrator' : 'Delegated Administrator'}
            </span>
          </div>
          <p className="text-sm font-semibold text-[#F97316] mt-0.5">{greeting}</p>
          <p className="text-xs text-slate-500 break-all">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={() => loadAdminData()}
          disabled={loadingData}
          className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1F3A] self-start sm:self-auto shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
          <span>{loadingData ? 'Refreshing...' : 'Refresh Data'}</span>
        </button>
      </div>

      {statusBanner && (
        <div className="flex items-start gap-2.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-4 py-3 rounded-xl">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span className="break-words">{statusBanner}</span>
        </div>
      )}

      {errorBanner && (
        <div className="flex items-start gap-2.5 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 px-4 py-3 rounded-xl">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span className="break-words">{errorBanner}</span>
        </div>
      )}

      {user.isMainAdmin && !mainAdminHasPassword && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <KeyRound className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
            <div className="text-xs text-slate-800">
              <p className="font-bold text-[#0B1F3A]">
                Main Administrator Password Not Set Yet
              </p>
              <p className="text-slate-700 mt-0.5">
                You are signed in via Google, so no local password is saved yet. Set your Main Administrator password in the <strong>Accounts</strong> tab to enable email &amp; password sign-in.
              </p>
            </div>
          </div>
          {tab !== 'users' && (
            <button
              type="button"
              onClick={() => setTab('users')}
              className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold shrink-0 self-start sm:self-auto"
            >
              Set Password Now &rarr;
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 max-w-full min-w-0">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              tab === t.id
                ? 'bg-[#0B1F3A] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
            {typeof t.badge === 'number' && t.badge > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold tabular-nums ${
                  tab === t.id ? 'bg-[#F97316] text-white' : 'bg-orange-100 text-[#F97316]'
                }`}
              >
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* OVERVIEW & ACTIVITY LOGS */}
      {tab === 'overview' && overview && (
        <div className="space-y-5 sm:space-y-6">
          {awaitingApprovalCount > 0 && (
            <div className="p-4 rounded-xl bg-orange-50 border border-orange-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
                <div className="text-xs text-slate-800">
                  <p className="font-bold text-[#0B1F3A]">
                    {awaitingApprovalCount} Seller Account{awaitingApprovalCount === 1 ? '' : 's'} Awaiting Verification / Approval
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    Review business profiles, supporting documents, and approve sellers to publish products.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTab('sellers');
                  setSellerFilter('needs_review');
                }}
                className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold shrink-0 self-start sm:self-auto"
              >
                Review &amp; Approve Sellers &rarr;
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <p className="text-[11px] sm:text-xs text-slate-500">Active Users</p>
              <p className="text-xl sm:text-2xl font-mono font-bold text-[#0B1F3A] tabular-nums mt-1">
                {overview.counts.totalActiveUsers ??
                  Number(overview.counts.totalBuyers || 0) + Number(overview.counts.totalSellers || 0)}
              </p>
              <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {overview.counts.totalBuyers} buyers &middot; {overview.counts.totalSellers} sellers
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <p className="text-[11px] sm:text-xs text-slate-500">Sellers (Approved / Active)</p>
              <p className="text-xl sm:text-2xl font-mono font-bold text-[#0B1F3A] tabular-nums mt-1">
                {overview.counts.approvedSellers} / {overview.counts.totalSellers}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <p className="text-[11px] sm:text-xs text-slate-500">Deleted Accounts</p>
              <p className="text-xl sm:text-2xl font-mono font-bold text-slate-700 tabular-nums mt-1">
                {overview.counts.deletedAccounts ?? 0}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTab('sellers');
                setSellerFilter('needs_review');
              }}
              className="text-left bg-white border border-orange-200 hover:border-[#F97316] rounded-xl p-3.5 sm:p-4 transition-colors"
            >
              <p className="text-[11px] sm:text-xs text-slate-500">Sellers Awaiting Review</p>
              <p className="text-xl sm:text-2xl font-mono font-bold text-[#F97316] tabular-nums mt-1">
                {overview.counts.pendingSellers}
              </p>
            </button>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <p className="text-[11px] sm:text-xs text-slate-500">Published Products</p>
              <p className="text-xl sm:text-2xl font-mono font-bold text-[#0B1F3A] tabular-nums mt-1">
                {overview.counts.publishedProducts}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <p className="text-[11px] sm:text-xs text-slate-500">Confirmed Volume</p>
              <p className="text-lg sm:text-xl font-mono font-bold text-emerald-700 tabular-nums mt-1">
                GHS {Number(overview.counts.confirmedPaymentVolume || 0).toFixed(2)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <p className="text-[11px] sm:text-xs text-slate-500">Online Checkout Volume</p>
              <p className="text-lg sm:text-xl font-mono font-bold text-emerald-700 tabular-nums mt-1">
                GHS {Number(overview.counts.paystackConfirmedVolume || 0).toFixed(2)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <p className="text-[11px] sm:text-xs text-slate-500">10% Platform Revenue</p>
              <p className="text-lg sm:text-xl font-mono font-bold text-[#0B1F3A] tabular-nums mt-1">
                GHS {Number(overview.counts.platformCommissionTotal || 0).toFixed(2)}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <p className="text-[11px] sm:text-xs text-slate-500">Auto-Payout Linked Sellers</p>
              <p className="text-lg sm:text-xl font-mono font-bold text-[#0B1F3A] tabular-nums mt-1">
                {overview.counts.paystackLinkedSellers || 0} / {overview.counts.totalSellers}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <p className="text-[11px] sm:text-xs text-slate-500">Agreement Signed</p>
              <p className="text-lg sm:text-xl font-mono font-bold text-[#0B1F3A] tabular-nums mt-1">
                {overview.counts.agreementAcceptedSellers || 0} / {overview.counts.totalSellers}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTab('refunds')}
              className="col-span-2 md:col-span-1 text-left bg-white border border-red-200 hover:border-red-400 rounded-xl p-3.5 sm:p-4 transition-colors"
            >
              <p className="text-[11px] sm:text-xs text-slate-500">Disputed / Open Refunds</p>
              <p className="text-lg sm:text-xl font-mono font-bold text-red-700 tabular-nums mt-1">
                {overview.counts.disputedRefundRequests || 0} / {overview.counts.pendingRefundRequests || 0}
              </p>
            </button>
          </div>

          {/* Anonymized Account Deletion Reasons */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  Account Deletion Reasons (Anonymous)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Track why buyers or sellers close their accounts so you can fix delivery, pricing, or checkout issues.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono font-semibold text-slate-700 tabular-nums">
                {overview.deletionSummary?.totalFeedback ?? 0} response
                {(overview.deletionSummary?.totalFeedback ?? 0) === 1 ? '' : 's'}
              </span>
            </div>

            {(!overview.deletionSummary?.byReason || overview.deletionSummary.byReason.length === 0) ? (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                No account deletion feedback yet. When a user deletes their account, their selected reason and optional comment will appear here anonymously.
              </p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-slate-700">Breakdown by Reason</p>
                  {overview.deletionSummary.byReason.map((row: { reason: string; count: number }) => {
                    const total = Math.max(1, Number(overview.deletionSummary?.totalFeedback || 1));
                    const pct = Math.round((Number(row.count) / total) * 100);
                    return (
                      <div key={row.reason} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="text-slate-700 truncate">{row.reason}</span>
                          <span className="font-mono font-semibold text-[#0B1F3A] tabular-nums shrink-0">
                            {row.count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#F97316]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">Recent Feedback Notes</p>
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {(overview.deletionSummary.recent || []).map(
                      (item: {
                        id: number;
                        userRole: string;
                        reason: string;
                        details: string;
                        createdAt: string;
                      }) => (
                        <div key={item.id} className="p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#0B1F3A]">
                              {item.reason}
                            </span>
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 shrink-0">
                              {item.userRole}
                            </span>
                          </div>
                          {item.details && (
                            <p className="text-slate-600">{item.details}</p>
                          )}
                          <p className="text-[10px] text-slate-400">
                            {item.createdAt}
                          </p>
                        </div>
                      )
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Platform Configuration */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#0B1F3A]">
              Platform & Security Configuration
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-bold text-[#0B1F3A]">Automated Split Settlement (GHS)</p>
                <p className="text-slate-600">
                  Online Payment Gateway:{' '}
                  <strong className={overview.settings.paystackConfigured ? 'text-emerald-700' : 'text-amber-700'}>
                    {overview.settings.paystackConfigured
                      ? 'Active (Server Gateway & Callback Verification Ready)'
                      : 'Pending (Configure Payment Gateway Secret Key in .env)'}
                  </strong>
                </p>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold tabular-nums">
                  Flat Fee: {overview.settings.platformFeePercent ?? 10}% Platform / 90% Seller
                </div>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-bold text-[#0B1F3A]">Seller-Controlled Promotions Policy</p>
                <p className="text-slate-600">
                  Promotional codes and product-level discounts are strictly managed by individual sellers inside their
                  Seller Dashboard. Buyers only redeem codes manually entered at checkout.
                </p>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                  Sellers Only (Product &amp; Store Scoped)
                </div>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-bold text-[#0B1F3A]">Brevo Email & Login OTP Status</p>
                <p className="text-slate-600">
                  Brevo API Key Configured:{' '}
                  <strong className={overview.settings.brevoConfigured ? 'text-emerald-700' : 'text-red-700'}>
                    {overview.settings.brevoConfigured ? 'Yes (Server Secret Active)' : 'No (Set BREVO_API_KEY in server env)'}
                  </strong>
                </p>
                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={overview.settings.requireLoginEmailOtp}
                    onChange={async (e) => {
                      try {
                        await apiRequest('/api/admin/settings', {
                          method: 'PUT',
                          body: { requireLoginEmailOtp: e.target.checked },
                        });
                        showSuccess('Login email OTP setting updated.');
                        await loadAdminData();
                      } catch (err: any) {
                        showError(err?.message || 'Could not update login OTP setting.');
                      }
                    }}
                  />
                  <span>Require email OTP verification on Buyer & Seller logins</span>
                </label>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-[#0B1F3A]">Google Analytics 4 (GA4) Integration</p>
                <span
                  className={`px-2 py-0.5 rounded font-semibold ${
                    overview.settings.gaMeasurementId
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {overview.settings.gaMeasurementId
                    ? `Active (${overview.settings.gaMeasurementId})`
                    : 'Not Configured'}
                </span>
              </div>
              <p className="text-slate-600">
                Enter your Google Analytics 4 Measurement ID (formatted like <code className="font-mono">G-XXXXXXXXXX</code>) to automatically track page views, searches, product views, cart additions, and completed purchases across AIDOOMART.
              </p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSavingGaSetting(true);
                  try {
                    const cleaned = gaMeasurementIdInput.trim().toUpperCase();
                    await apiRequest('/api/admin/settings', {
                      method: 'PUT',
                      body: { gaMeasurementId: cleaned },
                    });
                    configureAnalytics(cleaned);
                    await loadAdminData({ preserveBanner: true });
                    await refreshUser();
                    showSuccess(
                      cleaned
                        ? `Google Analytics (${cleaned}) is now active across AIDOOMART.`
                        : 'Google Analytics disabled.'
                    );
                  } catch (err: any) {
                    showError(err?.message || 'Could not update Google Analytics Measurement ID.');
                  } finally {
                    setSavingGaSetting(false);
                  }
                }}
                className="flex flex-col sm:flex-row gap-2 pt-1"
              >
                <input
                  type="text"
                  value={gaMeasurementIdInput}
                  onChange={(e) => setGaMeasurementIdInput(e.target.value)}
                  placeholder="G-XXXXXXXXXX"
                  maxLength={40}
                  className="flex-1 min-w-0 sm:max-w-xs px-3 py-2 border border-slate-300 rounded-lg bg-white font-mono text-xs uppercase"
                />
                <button
                  type="submit"
                  disabled={savingGaSetting}
                  className="px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] disabled:opacity-60 text-white font-semibold whitespace-nowrap"
                >
                  {savingGaSetting ? 'Saving...' : 'Save Measurement ID'}
                </button>
                {overview.settings.gaMeasurementId && (
                  <button
                    type="button"
                    disabled={savingGaSetting}
                    onClick={async () => {
                      setSavingGaSetting(true);
                      try {
                        await apiRequest('/api/admin/settings', {
                          method: 'PUT',
                          body: { gaMeasurementId: '' },
                        });
                        setGaMeasurementIdInput('');
                        configureAnalytics('');
                        await loadAdminData({ preserveBanner: true });
                        await refreshUser();
                        showSuccess('Google Analytics Measurement ID cleared.');
                      } catch (err: any) {
                        showError(err?.message || 'Could not clear Google Analytics Measurement ID.');
                      } finally {
                        setSavingGaSetting(false);
                      }
                    }}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold whitespace-nowrap"
                  >
                    Disable
                  </button>
                )}
              </form>
            </div>
          </div>

          {/* Platform Activity Logs */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#F97316]" />
                <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                  Platform Activity Logs ({overview.activityLogs?.length || 0})
                </h2>
              </div>
              <span className="text-[11px] text-slate-500">Signups, logins, profile updates &amp; approvals</span>
            </div>

            {!overview.activityLogs || overview.activityLogs.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                No marketplace activity logged yet. Seller registrations, profile edits, and approvals will appear here automatically.
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-100 text-xs max-h-96 overflow-y-auto">
                  {overview.activityLogs.map((log: any) => (
                    <div key={log.id} className="p-4 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-[#0B1F3A] break-words">{log.summary}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold capitalize shrink-0 text-[10px]">
                          {log.actorRole}
                        </span>
                      </div>
                      {log.actorEmail && (
                        <p className="text-[11px] text-slate-500 break-all">{log.actorEmail}</p>
                      )}
                      {log.details && (
                        <p className="text-[11px] text-slate-600 break-words">{log.details}</p>
                      )}
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        {new Date(log.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Activity</th>
                        <th className="px-4 py-3 font-semibold">Account</th>
                        <th className="px-4 py-3 font-semibold">Role</th>
                        <th className="px-4 py-3 font-semibold">Details</th>
                        <th className="px-4 py-3 font-semibold">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.activityLogs.map((log: any) => (
                        <tr key={log.id}>
                          <td className="px-4 py-2.5 font-semibold text-[#0B1F3A]">{log.summary}</td>
                          <td className="px-4 py-2.5 text-slate-600">{log.actorEmail || '—'}</td>
                          <td className="px-4 py-2.5 capitalize">{log.actorRole}</td>
                          <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">
                            {log.details || log.eventType}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Brevo Email Delivery Log */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#F97316]" />
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Recent Transactional Email Events
              </h2>
            </div>

            {overview.emailLogs.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                No email events recorded yet.
              </div>
            ) : (
              <>
                {/* Mobile Card View */}
                <div className="md:hidden divide-y divide-slate-100 text-xs">
                  {overview.emailLogs.map((log: any) => (
                    <div key={log.id} className="p-4 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-[#0B1F3A] break-all">
                          {log.recipientEmail}
                        </span>
                        <span
                          className={`font-semibold shrink-0 ${
                            log.status === 'sent' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-600 break-all">
                        {log.eventType}
                      </p>
                      {(log.brevoMessageId || log.errorMessage) && (
                        <p className="text-[11px] text-slate-500 break-all">
                          {log.brevoMessageId || log.errorMessage}
                        </p>
                      )}
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {new Date(log.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Desktop Table View */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Recipient</th>
                        <th className="px-4 py-3 font-semibold">Event</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Details</th>
                        <th className="px-4 py-3 font-semibold">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.emailLogs.map((log: any) => (
                        <tr key={log.id}>
                          <td className="px-4 py-2.5">{log.recipientEmail}</td>
                          <td className="px-4 py-2.5 font-mono">{log.eventType}</td>
                          <td className="px-4 py-2.5 font-semibold">
                            <span
                              className={
                                log.status === 'sent' ? 'text-emerald-700' : 'text-red-700'
                              }
                            >
                              {log.status}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">
                            {log.brevoMessageId || log.errorMessage || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500 tabular-nums">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* SELLER VERIFICATION */}
      {tab === 'sellers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: `All Sellers (${sellers.length})` },
                { id: 'needs_review', label: `Needs Review / Draft (${awaitingApprovalCount})` },
                {
                  id: 'approved',
                  label: `Approved (${sellers.filter((s) => s.applicationStatus === 'Approved').length})`,
                },
                {
                  id: 'other',
                  label: `Rejected / Suspended (${
                    sellers.filter((s) => ['Rejected', 'Suspended'].includes(s.applicationStatus))
                      .length
                  })`,
                },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSellerFilter(f.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  sellerFilter === f.id
                    ? 'bg-[#0B1F3A] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredSellers.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center text-sm text-slate-500">
              {sellers.length === 0
                ? 'No seller applications submitted yet.'
                : 'No seller applications match this filter.'}
            </div>
          ) : (
            filteredSellers.map((s) => {
              const form = reviewForms[s.id] || {
                applicationStatus: s.applicationStatus || 'Pending Review',
                verifiedBadge: Boolean(s.verifiedBadge),
                physicalInspectionConducted: Boolean(s.physicalInspectionConducted),
                physicalInspectionDate:
                  s.physicalInspectionDate || new Date().toISOString().slice(0, 10),
                physicalInspectionNotes: s.physicalInspectionNotes || '',
                adminFeedback: s.adminFeedback || '',
              };
              const isSaving = savingSellerId === s.id;

              return (
                <div key={s.id} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-4">
                    <div className="flex items-start gap-3 min-w-0">
                      {s.storefrontImage ? (
                        <SafeAssetImage
                          src={s.storefrontImage}
                          alt={s.businessName}
                          compact
                          className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-full bg-[#0B1F3A] text-white flex items-center justify-center text-sm font-bold shrink-0">
                          {String(s.businessName || s.legalName || 'S').slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-base sm:text-lg font-bold text-[#0B1F3A] break-words">
                            {s.businessName}
                          </h3>
                          {s.verifiedBadge && <VerifiedBadge />}
                        </div>
                        <p className="text-xs text-slate-600 mt-1 break-words">
                          Legal Name: <strong>{s.legalName}</strong> ·{' '}
                          <span className="break-all">{s.email}</span> (
                          {s.emailVerified ? 'Email Verified' : 'Email Unverified'}) · Tel:{' '}
                          {s.phone || 'Not provided'}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 break-words">
                          Address: {s.physicalAddress || 'Not provided yet'}{' '}
                          {s.locationCity ? `(${s.locationCity})` : ''}
                          {s.ghanaPostGps ? ` · GPS: ${s.ghanaPostGps}` : ''}
                        </p>
                        {s.ghanaCardNumber && (
                          <p className="text-xs text-slate-600 mt-0.5 font-mono">
                            Ghana Card ID: <strong>{s.ghanaCardNumber}</strong>
                          </p>
                        )}
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                              s.agreementAccepted
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {s.agreementAccepted
                              ? `Agreement Signed (${s.agreementVersion || '10%'})`
                              : 'Agreement Pending'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                              s.ghanaCardNumber && (s.documents?.length || 0) > 0
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {s.ghanaCardNumber && (s.documents?.length || 0) > 0
                              ? 'Ghana Card KYC Submitted'
                              : s.ghanaCardNumber
                                ? 'Ghana Card ID Only (No Scans)'
                                : 'Ghana Card KYC Pending'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                              s.paystackSubaccountCode
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {s.paystackSubaccountCode
                              ? `Payout ID: ${s.paystackSubaccountCode}${s.paystackAccountName ? ` (${s.paystackAccountName})` : ''}`
                              : 'No Payout Account'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <span
                      className={`self-start px-2.5 py-1 rounded-md border text-xs font-bold shrink-0 ${getStatusBadgeClasses(
                        s.applicationStatus
                      )}`}
                    >
                      {s.applicationStatus}
                    </span>
                  </div>

                  {s.description && <p className="text-xs text-slate-700 leading-relaxed">{s.description}</p>}

                  {s.businessPhotos && s.businessPhotos.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-700">Storefront &amp; Business Photos</p>
                      <div className="flex flex-wrap gap-2">
                        {s.businessPhotos.map((photo: string) => (
                          <SafeAssetImage
                            key={photo}
                            src={photo}
                            alt={s.businessName}
                            className="w-16 h-16 rounded-lg object-cover border border-slate-200"
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Private Verification Documents */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700">
                      Private KYC &amp; Supporting Documents ({s.documents?.length || 0})
                    </p>
                    {s.documents?.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {s.documents.map((doc: any) => {
                          const docTypeLabel =
                            doc.docType === 'ghana_card_front'
                              ? 'Ghana Card Front'
                              : doc.docType === 'ghana_card_back'
                                ? 'Ghana Card Back'
                                : doc.docType === 'business_registration'
                                  ? 'ORC Registration'
                                  : doc.docType === 'proof_of_address'
                                    ? 'Proof of Address'
                                    : 'Supporting Doc';
                          return (
                            <a
                              key={doc.id}
                              href={`/api/admin/documents/${doc.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-[#0B1F3A]"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                              <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-700 shrink-0">
                                {docTypeLabel}
                              </span>
                              <span className="break-all">{doc.originalName}</span>
                            </a>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">No verification documents uploaded yet.</p>
                    )}
                  </div>

                  {/* Per-Seller Verification & Activity Log */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700">
                      Seller Activity &amp; Audit Log ({s.auditLogs?.length || 0})
                    </p>
                    {s.auditLogs?.length > 0 ? (
                      <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg bg-slate-50/70 text-[11px]">
                        {s.auditLogs.map((log: any) => (
                          <div key={log.id} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                            <div className="min-w-0">
                              <span className="font-semibold text-[#0B1F3A]">{log.action}</span>
                              {log.notes && <span className="text-slate-600"> — {log.notes}</span>}
                            </div>
                            <span className="text-slate-400 shrink-0 tabular-nums">
                              {log.actorName} · {new Date(log.createdAt).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">No seller audit entries recorded yet.</p>
                    )}
                  </div>

                  {/* Inline Per-Seller Decision Feedback */}
                  {sellerFeedback[s.id] && (
                    <div
                      className={`text-xs font-semibold px-3.5 py-2.5 rounded-lg border ${
                        sellerFeedback[s.id].ok
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-red-50 text-red-800 border-red-200'
                      }`}
                    >
                      {sellerFeedback[s.id].text}
                    </div>
                  )}

                  {/* Quick One-Click Approval Actions */}
                  {!(s.applicationStatus === 'Approved' && s.verifiedBadge) && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                          handleSellerDecision(s, {
                            applicationStatus: 'Approved',
                            verifiedBadge: true,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>{isSaving ? 'Updating...' : 'Approve & Grant Verified Badge'}</span>
                      </button>
                      {s.applicationStatus !== 'Approved' && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() =>
                            handleSellerDecision(s, {
                              applicationStatus: 'Approved',
                              verifiedBadge: false,
                            })
                          }
                          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{isSaving ? 'Updating...' : 'Approve Seller'}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Full Admin Verification Decision Form */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Application Status
                        </label>
                        <select
                          value={form.applicationStatus}
                          onChange={(e) => {
                            const nextStatus = e.target.value;
                            setReviewForms({
                              ...reviewForms,
                              [s.id]: {
                                ...form,
                                applicationStatus: nextStatus,
                                verifiedBadge: nextStatus === 'Approved' ? form.verifiedBadge : false,
                              },
                            });
                          }}
                          className="w-full min-h-[40px] px-3 py-2 border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="Draft">Draft (Incomplete Registration)</option>
                          <option value="Pending Review">Pending Review</option>
                          <option value="Additional Information Required">
                            Additional Information Required
                          </option>
                          <option value="Approved">Approved</option>
                          <option value="Rejected">Rejected</option>
                          <option value="Suspended">Suspended</option>
                        </select>
                      </div>

                      <div className="flex items-center sm:items-end sm:pb-2 pt-1">
                        <label className="flex items-center gap-2 font-semibold text-[#0B1F3A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.verifiedBadge}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setReviewForms({
                                ...reviewForms,
                                [s.id]: {
                                  ...form,
                                  verifiedBadge: checked,
                                  applicationStatus: checked ? 'Approved' : form.applicationStatus,
                                },
                              });
                            }}
                          />
                          <span>Grant Verified Seller Badge</span>
                        </label>
                      </div>

                      <div className="flex items-center sm:items-end sm:pb-2 pt-1">
                        <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.physicalInspectionConducted}
                            onChange={(e) =>
                              setReviewForms({
                                ...reviewForms,
                                [s.id]: { ...form, physicalInspectionConducted: e.target.checked },
                              })
                            }
                          />
                          <span>Physical Inspection Conducted</span>
                        </label>
                      </div>
                    </div>

                    {form.physicalInspectionConducted && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="date"
                          value={form.physicalInspectionDate}
                          onChange={(e) =>
                            setReviewForms({
                              ...reviewForms,
                              [s.id]: { ...form, physicalInspectionDate: e.target.value },
                            })
                          }
                          className="min-h-[40px] px-3 py-2 border border-slate-300 rounded-lg bg-white"
                        />
                        <input
                          type="text"
                          value={form.physicalInspectionNotes}
                          onChange={(e) =>
                            setReviewForms({
                              ...reviewForms,
                              [s.id]: { ...form, physicalInspectionNotes: e.target.value },
                            })
                          }
                          placeholder="Physical inspection findings..."
                          className="min-h-[40px] px-3 py-2 border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                    )}

                    <input
                      type="text"
                      value={form.adminFeedback}
                      onChange={(e) =>
                        setReviewForms({
                          ...reviewForms,
                          [s.id]: { ...form, adminFeedback: e.target.value },
                        })
                      }
                      placeholder="Reviewer notes or additional info request (emailed to seller)..."
                      className="w-full min-h-[40px] px-3 py-2 border border-slate-300 rounded-lg bg-white"
                    />

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleSellerDecision(s)}
                      className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] disabled:opacity-60 text-white font-semibold"
                    >
                      {isSaving ? 'Saving Decision...' : 'Save Verification Decision'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ACCOUNTS */}
      {tab === 'users' && (
        <div className="space-y-6">
          {user.isMainAdmin ? (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0B1F3A] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#F97316]" />
                    <span>Administrator Team Management</span>
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Create delegated administrator accounts for trusted staff and manage all password resets strictly from your Main Administrator dashboard.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold self-start sm:self-auto">
                  Main Admin Only
                </span>
              </div>

              <form
                onSubmit={handleSaveMainAdminPassword}
                className={`rounded-xl border p-4 space-y-3 ${
                  mainAdminHasPassword
                    ? 'bg-slate-50 border-slate-200'
                    : 'bg-amber-50 border-amber-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[#0B1F3A] flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-[#F97316]" />
                      <span>
                        {mainAdminHasPassword
                          ? 'Change My Main Administrator Password'
                          : 'Set My Main Administrator Password'}
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {mainAdminHasPassword
                        ? 'Update the email/password login credentials for your Main Administrator account.'
                        : 'No password is saved in this database yet (currently Google Sign-In only). Set one below so email & password sign-in works immediately.'}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {mainAdminHasPassword && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Current Password
                      </label>
                      <input
                        type="password"
                        required
                        value={mainPwForm.currentPassword}
                        onChange={(e) =>
                          setMainPwForm({ ...mainPwForm, currentPassword: e.target.value })
                        }
                        placeholder="Current password"
                        className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={mainPwForm.newPassword}
                      onChange={(e) =>
                        setMainPwForm({ ...mainPwForm, newPassword: e.target.value })
                      }
                      placeholder="8+ chars, upper/lower/num/symbol"
                      className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={mainPwForm.confirmPassword}
                      onChange={(e) =>
                        setMainPwForm({ ...mainPwForm, confirmPassword: e.target.value })
                      }
                      placeholder="Repeat new password"
                      className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingMainPw}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-4 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>
                      {savingMainPw
                        ? 'Saving...'
                        : mainAdminHasPassword
                          ? 'Update Main Admin Password'
                          : 'Save Main Admin Password'}
                    </span>
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleCreateAdmin}
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4"
              >
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={createAdminForm.fullName}
                    onChange={(e) =>
                      setCreateAdminForm({ ...createAdminForm, fullName: e.target.value })
                    }
                    placeholder="e.g. Kwame Boateng"
                    className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Administrator Email
                  </label>
                  <input
                    type="email"
                    required
                    value={createAdminForm.email}
                    onChange={(e) =>
                      setCreateAdminForm({ ...createAdminForm, email: e.target.value })
                    }
                    placeholder="staff@shopaidoomart.com"
                    className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Phone (optional)
                  </label>
                  <input
                    type="tel"
                    value={createAdminForm.phone}
                    onChange={(e) =>
                      setCreateAdminForm({ ...createAdminForm, phone: e.target.value })
                    }
                    placeholder="+233..."
                    className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Initial Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={createAdminForm.password}
                    onChange={(e) =>
                      setCreateAdminForm({ ...createAdminForm, password: e.target.value })
                    }
                    placeholder="8+ chars, upper/lower/num/symbol"
                    className="w-full min-h-[38px] px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                  />
                </div>
                <div className="md:col-span-2 lg:col-span-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] text-slate-500">
                    Delegated administrators cannot reset their own passwords, create other admins, or modify the Main Administrator account.
                  </p>
                  <button
                    type="submit"
                    disabled={creatingAdmin}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] disabled:opacity-60 text-white text-xs font-semibold shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{creatingAdmin ? 'Creating Admin...' : 'Create Administrator'}</span>
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                {usersList
                  .filter((u) => u.role === 'admin')
                  .map((adm) => {
                    const isResetOpen = resetPwAdminId === adm.id;
                    const isRevokeConfirm = confirmRevokeAdminId === adm.id;
                    const isBusy = busyAdminId === adm.id;
                    return (
                      <div key={adm.id} className="p-4 bg-white space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-[#0B1F3A] break-words">
                                {adm.fullName}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                  adm.isMainAdmin
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-blue-50 text-blue-800 border-blue-200'
                                }`}
                              >
                                {adm.isMainAdmin ? 'Main Administrator' : 'Delegated Administrator'}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                  adm.accountStatus === 'Active'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-red-50 text-red-700 border-red-200'
                                }`}
                              >
                                {adm.accountStatus}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 break-all">
                              {adm.email}
                              {adm.phone ? ` · ${adm.phone}` : ''}
                            </p>
                          </div>

                          {adm.isMainAdmin ? (
                            <span className="text-[11px] text-slate-500 font-medium shrink-0">
                              Primary Owner Account (Protected)
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  if (isResetOpen) {
                                    setResetPwAdminId(null);
                                    setResetPwValue('');
                                  } else {
                                    setConfirmRevokeAdminId(null);
                                    setResetPwAdminId(adm.id);
                                    setResetPwValue('');
                                  }
                                }}
                                className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1.5 rounded-lg border border-[#0B1F3A] text-[#0B1F3A] hover:bg-[#0B1F3A] hover:text-white text-xs font-semibold"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                                <span>Reset Password</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleAdminStatus(adm)}
                                className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-60"
                              >
                                {adm.accountStatus === 'Suspended' ? 'Activate' : 'Suspend'}
                              </button>
                              {isRevokeConfirm ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleRevokeAdmin(adm.id)}
                                    className="min-h-[34px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-60"
                                  >
                                    {isBusy ? 'Revoking...' : 'Confirm Revoke'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setConfirmRevokeAdminId(null)}
                                    className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setResetPwAdminId(null);
                                    setConfirmRevokeAdminId(adm.id);
                                  }}
                                  className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>Revoke Admin</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {isResetOpen && !adm.isMainAdmin && (
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-slate-100">
                            <input
                              type="password"
                              value={resetPwValue}
                              onChange={(e) => setResetPwValue(e.target.value)}
                              placeholder="Enter new strong password (8+ chars, upper/lower/num/symbol)"
                              className="flex-1 min-h-[36px] px-3 py-1.5 border border-slate-300 rounded-lg text-xs"
                            />
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={resettingAdminPw}
                                onClick={() => handleResetAdminPassword(adm.id)}
                                className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-semibold"
                              >
                                {resettingAdminPw ? 'Updating...' : 'Save New Password'}
                              </button>
                              <button
                                type="button"
                                disabled={resettingAdminPw}
                                onClick={() => {
                                  setResetPwAdminId(null);
                                  setResetPwValue('');
                                }}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          ) : (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700">
              You are signed in as a <strong>Delegated Administrator</strong>. Creating additional administrators or resetting administrator passwords can only be done by the Main Administrator.
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100 text-xs">
              {usersList.map((u) => {
                const accountDisplayName =
                  u.role === 'seller'
                    ? u.businessName || getFirstName(u.fullName)
                    : getFirstName(u.fullName);
                const roleLabel =
                  u.role === 'admin'
                    ? u.isMainAdmin
                      ? 'Main Admin'
                      : 'Delegated Admin'
                    : u.role;
                return (
                  <div key={u.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-[#0B1F3A] break-words">
                          {accountDisplayName}
                        </p>
                        <p className="text-slate-600 break-all">{u.email}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold capitalize shrink-0">
                        {roleLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>Email Verified: {u.emailVerified ? 'Yes' : 'No'}</span>
                      <span>Status: <strong>{u.accountStatus}</strong></span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {u.role === 'seller' && (
                        <button
                          type="button"
                          onClick={() => setTab('sellers')}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0B1F3A] text-white font-semibold"
                        >
                          Review Seller
                        </button>
                      )}
                      {u.role !== 'admin' && (
                        <select
                          value={u.accountStatus}
                          onChange={async (e) => {
                            try {
                              await apiRequest(`/api/admin/users/${u.id}/status`, {
                                method: 'PATCH',
                                body: { accountStatus: e.target.value },
                              });
                              showSuccess(`Updated ${u.email} status.`);
                              await loadAdminData();
                            } catch (err: any) {
                              showError(err?.message || 'Could not update account status.');
                            }
                          }}
                          className="min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                        >
                          <option value="Active">Active</option>
                          <option value="Restricted">Restricted</option>
                          <option value="Suspended">Suspended</option>
                        </select>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Buyer First Name / Seller Business</th>
                    <th className="px-4 py-3 font-semibold">Email</th>
                    <th className="px-4 py-3 font-semibold">Role</th>
                    <th className="px-4 py-3 font-semibold">Verified</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usersList.map((u) => {
                    const accountDisplayName =
                      u.role === 'seller'
                        ? u.businessName || getFirstName(u.fullName)
                        : getFirstName(u.fullName);
                    const roleLabel =
                      u.role === 'admin'
                        ? u.isMainAdmin
                          ? 'Main Admin'
                          : 'Delegated Admin'
                        : u.role;
                    return (
                      <tr key={u.id}>
                        <td className="px-4 py-3 font-semibold text-[#0B1F3A]">{accountDisplayName}</td>
                        <td className="px-4 py-3">{u.email}</td>
                        <td className="px-4 py-3 capitalize">{roleLabel}</td>
                        <td className="px-4 py-3">{u.emailVerified ? 'Yes' : 'No'}</td>
                        <td className="px-4 py-3 font-semibold">{u.accountStatus}</td>
                        <td className="px-4 py-3 text-right space-x-2">
                          {u.role === 'seller' && (
                            <button
                              type="button"
                              onClick={() => setTab('sellers')}
                              className="px-2.5 py-1 rounded border border-[#0B1F3A] text-[#0B1F3A] hover:bg-[#0B1F3A] hover:text-white font-semibold"
                            >
                              Review
                            </button>
                          )}
                          {u.role !== 'admin' && (
                            <select
                              value={u.accountStatus}
                              onChange={async (e) => {
                                try {
                                  await apiRequest(`/api/admin/users/${u.id}/status`, {
                                    method: 'PATCH',
                                    body: { accountStatus: e.target.value },
                                  });
                                  showSuccess(`Updated ${u.email} status.`);
                                  await loadAdminData();
                                } catch (err: any) {
                                  showError(err?.message || 'Could not update account status.');
                                }
                              }}
                              className="px-2 py-1 border border-slate-300 rounded text-xs"
                            >
                              <option value="Active">Active</option>
                              <option value="Restricted">Restricted</option>
                              <option value="Suspended">Suspended</option>
                            </select>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PRODUCTS & CATEGORIES */}
      {tab === 'products' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#0B1F3A]">
              Manage Marketplace Categories
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiRequest('/api/admin/categories', {
                    method: 'POST',
                    body: { name: newCategoryName, description: newCategoryDesc },
                  });
                  setNewCategoryName('');
                  setNewCategoryDesc('');
                  showSuccess('Category added.');
                  await loadAdminData();
                } catch (err: any) {
                  showError(err?.message || 'Could not add category.');
                }
              }}
              className="space-y-2"
            >
              <input
                type="text"
                required
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="New category name"
                className="w-full min-h-[40px] px-3 py-2 border border-slate-300 rounded-lg text-xs"
              />
              <input
                type="text"
                value={newCategoryDesc}
                onChange={(e) => setNewCategoryDesc(e.target.value)}
                placeholder="Short description"
                className="w-full min-h-[40px] px-3 py-2 border border-slate-300 rounded-lg text-xs"
              />
              <button
                type="submit"
                className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold"
              >
                Add Category
              </button>
            </form>

            <div className="divide-y divide-slate-100 border-t border-slate-200 pt-2">
              {categoriesList.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">{c.name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiRequest(`/api/admin/categories/${c.id}`, {
                          method: 'PATCH',
                          body: { active: !c.active },
                        });
                        await loadAdminData();
                      } catch (err: any) {
                        showError(err?.message || 'Could not update category.');
                      }
                    }}
                    className={`min-h-[32px] px-2 font-semibold ${
                      c.active ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  >
                    {c.active ? 'Active' : 'Inactive'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            {/* Prohibited Items & Duplicate Guard Settings */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                    Prohibited Items &amp; Duplicate Guard
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Automatically block or flag restricted products and remove duplicate listings per seller.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={scanningDuplicates}
                  onClick={async () => {
                    setScanningDuplicates(true);
                    setDuplicateScanSummary('');
                    try {
                      const res = await apiRequest<{
                        message: string;
                        duplicatesFound: number;
                        removedCount: number;
                      }>('/api/admin/products/scan-duplicates', {
                        method: 'POST',
                        body: { autoRemove: true },
                      });
                      setDuplicateScanSummary(res.message);
                      showSuccess(res.message);
                      await loadAdminData({ preserveBanner: true });
                    } catch (err: any) {
                      showError(err?.message || 'Could not scan for duplicate products.');
                    } finally {
                      setScanningDuplicates(false);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#16345C] disabled:opacity-60 text-white text-xs font-semibold shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningDuplicates ? 'animate-spin' : ''}`} />
                  <span>{scanningDuplicates ? 'Scanning...' : 'Scan & Auto-Remove Duplicates'}</span>
                </button>
              </div>

              {duplicateScanSummary && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 font-medium">
                  {duplicateScanSummary}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoRemoveDuplicates}
                    onChange={(e) => setAutoRemoveDuplicates(e.target.checked)}
                    className="mt-0.5 accent-[#F97316]"
                  />
                  <span>
                    <span className="block font-semibold text-[#0B1F3A]">
                      Auto-block duplicate uploads
                    </span>
                    <span className="text-slate-500">
                      Prevent sellers from uploading duplicates of their active listings.
                    </span>
                  </span>
                </label>

                <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
                  <label className="block font-semibold text-[#0B1F3A]">
                    When prohibited term is detected:
                  </label>
                  <select
                    value={prohibitedAutoAction}
                    onChange={(e) =>
                      setProhibitedAutoAction(e.target.value === 'flag' ? 'flag' : 'block')
                    }
                    className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                  >
                    <option value="block">Block seller from saving listing</option>
                    <option value="flag">Save hidden &amp; flag for Admin review</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0B1F3A]">
                  Prohibited Keywords (comma-separated)
                </label>
                <textarea
                  rows={2}
                  value={prohibitedKeywordsInput}
                  onChange={(e) => setProhibitedKeywordsInput(e.target.value)}
                  placeholder="firearm, ammunition, tramadol, counterfeit currency..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-800"
                />
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500">
                    Matches whole words in product title, description, and category.
                  </span>
                  <button
                    type="button"
                    disabled={savingModerationSettings}
                    onClick={async () => {
                      setSavingModerationSettings(true);
                      try {
                        await apiRequest('/api/admin/settings', {
                          method: 'PUT',
                          body: {
                            prohibitedKeywordsText: prohibitedKeywordsInput,
                            prohibitedAutoAction,
                            autoRemoveDuplicates,
                          },
                        });
                        showSuccess('Prohibited items & duplicate guard rules saved.');
                        await loadAdminData({ preserveBanner: true });
                      } catch (err: any) {
                        showError(err?.message || 'Could not save moderation rules.');
                      } finally {
                        setSavingModerationSettings(false);
                      }
                    }}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white text-xs font-semibold shrink-0"
                  >
                    {savingModerationSettings ? 'Saving...' : 'Save Guard Rules'}
                  </button>
                </div>
              </div>
            </div>

            {/* Product Moderation Queue */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              {(() => {
                const moderatedCount = productsList.filter(
                  (p) =>
                    p.moderatedReason ||
                    (p.moderationStatus && p.moderationStatus !== 'Approved')
                ).length;
                const prohibitedCount = productsList.filter(
                  (p) =>
                    (p.liveProhibitedMatches && p.liveProhibitedMatches.length > 0) ||
                    (p.prohibitedFlags && p.prohibitedFlags.length > 0) ||
                    p.moderationStatus === 'Removed - Prohibited'
                ).length;
                const duplicateCount = productsList.filter(
                  (p) =>
                    Boolean(p.liveDuplicateOfId) ||
                    Boolean(p.duplicateOfProductId) ||
                    p.moderationStatus === 'Removed - Duplicate'
                ).length;

                const filteredProducts = productsList.filter((p) => {
                  if (productModFilter === 'moderated') {
                    return Boolean(
                      p.moderatedReason ||
                        (p.moderationStatus && p.moderationStatus !== 'Approved')
                    );
                  }
                  if (productModFilter === 'prohibited') {
                    return Boolean(
                      (p.liveProhibitedMatches && p.liveProhibitedMatches.length > 0) ||
                        (p.prohibitedFlags && p.prohibitedFlags.length > 0) ||
                        p.moderationStatus === 'Removed - Prohibited'
                    );
                  }
                  if (productModFilter === 'duplicates') {
                    return Boolean(
                      p.liveDuplicateOfId ||
                        p.duplicateOfProductId ||
                        p.moderationStatus === 'Removed - Duplicate'
                    );
                  }
                  return true;
                });

                const getModBadgeClasses = (status: string) => {
                  if (status === 'Approved')
                    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
                  if (status === 'Takedown Requested' || status === 'Flagged')
                    return 'bg-amber-50 text-amber-800 border-amber-200';
                  if (status === 'Removed - Prohibited' || status === 'Removed - Duplicate')
                    return 'bg-red-50 text-red-700 border-red-200';
                  return 'bg-slate-100 text-slate-700 border-slate-300';
                };

                return (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                        Product Moderation ({filteredProducts.length})
                      </h2>
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {(
                          [
                            ['all', `All (${productsList.length})`],
                            ['moderated', `Moderated (${moderatedCount})`],
                            ['prohibited', `Prohibited (${prohibitedCount})`],
                            ['duplicates', `Duplicates (${duplicateCount})`],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setProductModFilter(key)}
                            className={`px-2.5 py-1 rounded-md font-semibold border transition-colors ${
                              productModFilter === key
                                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {filteredProducts.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        No seller products match this filter.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200 text-xs">
                        {filteredProducts.map((p) => {
                          const currentStatus =
                            p.moderationStatus || (p.moderatedReason ? 'Hidden' : 'Approved');
                          const reasonVal =
                            productReasonInputs[p.id] ??
                            p.moderatedReason ??
                            '';
                          const liveProhibited: string[] = p.liveProhibitedMatches || [];
                          const storedProhibited: string[] = p.prohibitedFlags || [];
                          const matchedTerms = Array.from(
                            new Set([...liveProhibited, ...storedProhibited])
                          );
                          const isBusy = busyProductId === p.id;

                          const runModerationAction = async (
                            action: 'request_takedown' | 'mark_prohibited' | 'remove_duplicate' | 'restore'
                          ) => {
                            setBusyProductId(p.id);
                            try {
                              const payload: Record<string, unknown> = { action };
                              if (action !== 'restore') {
                                payload.moderatedReason = reasonVal.trim();
                              } else {
                                payload.clearModeration = true;
                              }
                              const res = await apiRequest<{ message: string }>(
                                `/api/admin/products/${p.id}/moderate`,
                                {
                                  method: 'PATCH',
                                  body: payload,
                                }
                              );
                              showSuccess(res.message || 'Product moderation updated.');
                              await loadAdminData({ preserveBanner: true });
                            } catch (err: any) {
                              showError(err?.message || 'Could not update product moderation.');
                            } finally {
                              setBusyProductId(null);
                            }
                          };

                          return (
                            <div key={p.id} className="py-4 space-y-2.5">
                              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                <div className="flex items-start gap-3 min-w-0">
                                  {p.images?.[0] ? (
                                    <SafeAssetImage
                                      src={p.images[0]}
                                      alt={p.title}
                                      className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 text-slate-400">
                                      <Package className="w-5 h-5" />
                                    </div>
                                  )}
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="font-bold text-[#0B1F3A] text-sm break-words">
                                        {p.title}
                                      </p>
                                      <span
                                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${getModBadgeClasses(
                                          currentStatus
                                        )}`}
                                      >
                                        {currentStatus}
                                      </span>
                                    </div>
                                    <p className="text-slate-500">
                                      #{p.id} · {p.sellerBusinessName} · {p.categoryName} · GHS{' '}
                                      {Number(p.price).toFixed(2)} · Stock: {p.stock} ·{' '}
                                      {p.published ? 'Published' : 'Unpublished'}
                                    </p>

                                    {matchedTerms.length > 0 && (
                                      <p className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1 inline-block mr-1.5">
                                        Prohibited keyword match: {matchedTerms.join(', ')}
                                      </p>
                                    )}
                                    {(p.liveDuplicateOfId || p.duplicateOfProductId) && (
                                      <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 inline-block">
                                        Duplicate of #{p.liveDuplicateOfId || p.duplicateOfProductId}
                                        {p.liveDuplicateOfTitle
                                          ? ` ("${p.liveDuplicateOfTitle}")`
                                          : ''}
                                      </p>
                                    )}
                                    {p.moderatedReason && (
                                      <p className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5">
                                        <span className="font-semibold">Moderation Note:</span>{' '}
                                        {p.moderatedReason}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                <select
                                  value=""
                                  onChange={(e) => {
                                    if (!e.target.value) return;
                                    setProductReasonInputs((prev) => ({
                                      ...prev,
                                      [p.id]: e.target.value,
                                    }));
                                  }}
                                  className="sm:col-span-4 min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
                                >
                                  <option value="">Choose preset reason...</option>
                                  <option value="Prohibited item — please take this listing down immediately.">
                                    Prohibited item
                                  </option>
                                  <option value="Suspected counterfeit or unauthorized product.">
                                    Counterfeit / Unauthorized
                                  </option>
                                  <option value="Duplicate listing of an existing product in your shop.">
                                    Duplicate listing
                                  </option>
                                  <option value="Misleading title, images, or pricing — please remove or correct.">
                                    Misleading details / pricing
                                  </option>
                                </select>
                                <input
                                  type="text"
                                  value={reasonVal}
                                  onChange={(e) =>
                                    setProductReasonInputs((prev) => ({
                                      ...prev,
                                      [p.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Enter notice/reason for seller (required for takedown or prohibited)"
                                  className="sm:col-span-8 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-800"
                                />
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runModerationAction('request_takedown')}
                                  className="min-h-[34px] px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-semibold disabled:opacity-50"
                                >
                                  Ask Seller to Remove
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runModerationAction('mark_prohibited')}
                                  className="min-h-[34px] px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-semibold disabled:opacity-50"
                                >
                                  Mark Prohibited &amp; Remove
                                </button>
                                {(p.moderatedReason || currentStatus !== 'Approved') && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => runModerationAction('restore')}
                                    className="min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold disabled:opacity-50"
                                  >
                                    Restore Listing
                                  </button>
                                )}
                                {confirmDeleteProductId === p.id ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={async () => {
                                        setBusyProductId(p.id);
                                        try {
                                          const res = await apiRequest<{ message: string }>(
                                            `/api/admin/products/${p.id}`,
                                            {
                                              method: 'DELETE',
                                              body: { reason: reasonVal.trim() },
                                            }
                                          );
                                          setConfirmDeleteProductId(null);
                                          showSuccess(res.message || 'Product removed.');
                                          await loadAdminData({ preserveBanner: true });
                                        } catch (err: any) {
                                          showError(err?.message || 'Could not remove product.');
                                        } finally {
                                          setBusyProductId(null);
                                        }
                                      }}
                                      className="min-h-[34px] px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-50"
                                    >
                                      Confirm Delete
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteProductId(null)}
                                      className="min-h-[34px] px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 font-semibold"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setConfirmDeleteProductId(p.id)}
                                    className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-300 hover:border-red-300 hover:text-red-700 text-slate-700 font-semibold disabled:opacity-50"
                                  >
                                    Delete Permanently
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* HOMEPAGE PROMOTIONS & PLATFORM DISCOUNTS */}
      {tab === 'promotions' && (
        <div className="space-y-6">
          <AdminPlatformCampaignsPanel
            campaigns={platformCampaigns}
            onChanged={(nextCampaigns, msg) => {
              setPlatformCampaigns(nextCampaigns);
              showSuccess(msg);
            }}
            onError={showError}
          />

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#0B1F3A]">
              Seller Homepage Promotions Review ({promotionsList.length})
            </h2>
          {promotionsList.length === 0 ? (
            <p className="text-sm text-slate-500">No seller promotions submitted.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {promotionsList.map((pr) => (
                <div
                  key={pr.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[#0B1F3A]">{pr.title}</p>
                    <p className="text-slate-600 break-words">
                      {pr.sellerBusinessName} · {pr.description}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="font-semibold text-[#F97316]">{pr.status}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest(`/api/admin/promotions/${pr.id}/review`, {
                            method: 'PATCH',
                            body: { status: 'Published' },
                          });
                          showSuccess('Promotion published.');
                          await loadAdminData();
                        } catch (err: any) {
                          showError(err?.message || 'Could not publish promotion.');
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold"
                    >
                      Publish
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest(`/api/admin/promotions/${pr.id}/review`, {
                            method: 'PATCH',
                            body: { status: 'Rejected' },
                          });
                          showSuccess('Promotion rejected.');
                          await loadAdminData();
                        } catch (err: any) {
                          showError(err?.message || 'Could not reject promotion.');
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          </div>
        </div>
      )}

      {/* ORDERS & PAYMENTS */}
      {tab === 'orders' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-base font-bold text-[#0B1F3A]">
              Order & Online Payment Oversight
            </h2>
            <div className="flex gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search AM... code"
                  className="w-full sm:w-56 min-h-[38px] pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono"
                />
              </div>
              <button
                type="button"
                onClick={() => loadAdminData()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#0B1F3A] text-white text-xs font-semibold shrink-0"
              >
                Search
              </button>
            </div>
          </div>

          {ordersList.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              No matching orders found.
            </div>
          ) : (
            <>
              {/* Mobile Order Cards */}
              <div className="md:hidden divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                {ordersList.map((o) => (
                  <div key={o.id} className="p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0B1F3A]">
                        {o.orderReference}
                      </span>
                      <span className="font-mono font-bold text-[#0B1F3A] tabular-nums">
                        GHS {Number(o.totalAmount).toFixed(2)}
                      </span>
                    </div>
                    <p className="text-slate-600">
                      Buyer: <strong>{getFirstName(o.buyerName)}</strong> → Seller:{' '}
                      <strong>{o.sellerBusinessName}</strong>
                    </p>
                    <p className="text-slate-600">
                      Gateway: <strong className="uppercase">{o.paymentGateway === 'paystack' ? 'ONLINE' : 'LEGACY'}</strong> · 10% Fee:{' '}
                      <span className="font-mono tabular-nums">
                        GHS {Number(o.platformFeeAmount || 0).toFixed(2)}
                      </span>
                    </p>
                    {(o.courierName || o.waybillNumber) && (
                      <p className="text-slate-500">
                        Courier: {o.courierName || '—'} · Waybill:{' '}
                        <span className="font-mono">{o.waybillNumber || '—'}</span>
                      </p>
                    )}
                    <p className="text-slate-500">Order: {o.orderStatus}</p>
                    <p className="font-semibold text-[#F97316]">Payment: {o.paymentStatus}</p>
                    {o.escrowStatus && o.escrowStatus !== 'Not Funded' && (
                      <p className="text-slate-600">
                        Escrow: <strong className="text-[#0B1F3A]">{o.escrowStatus}</strong>
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Orders Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Reference</th>
                      <th className="px-3 py-2.5 font-semibold">Buyer</th>
                      <th className="px-3 py-2.5 font-semibold">Seller</th>
                      <th className="px-3 py-2.5 font-semibold">Gross</th>
                      <th className="px-3 py-2.5 font-semibold">10% Fee</th>
                      <th className="px-3 py-2.5 font-semibold">Gateway</th>
                      <th className="px-3 py-2.5 font-semibold">Courier / Waybill</th>
                      <th className="px-3 py-2.5 font-semibold">Order Status</th>
                      <th className="px-3 py-2.5 font-semibold">Payment &amp; Escrow</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ordersList.map((o) => (
                      <tr key={o.id}>
                        <td className="px-3 py-2.5 font-mono font-bold text-[#0B1F3A]">
                          {o.orderReference}
                        </td>
                        <td className="px-3 py-2.5">{getFirstName(o.buyerName)}</td>
                        <td className="px-3 py-2.5">{o.sellerBusinessName}</td>
                        <td className="px-3 py-2.5 font-mono tabular-nums">
                          GHS {Number(o.totalAmount).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-slate-600">
                          GHS {Number(o.platformFeeAmount || 0).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 uppercase font-semibold">
                          {o.paymentGateway === 'paystack' ? 'ONLINE' : 'LEGACY'}
                        </td>
                        <td className="px-3 py-2.5">
                          {o.courierName || o.waybillNumber ? (
                            <span className="font-mono text-[11px]">
                              {o.courierName || 'Courier'}
                              {o.waybillNumber ? ` (${o.waybillNumber})` : ''}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2.5">{o.orderStatus}</td>
                        <td className="px-3 py-2.5">
                          <span className="font-semibold text-[#F97316] block">{o.paymentStatus}</span>
                          {o.escrowStatus && o.escrowStatus !== 'Not Funded' && (
                            <span className="text-[11px] font-medium text-[#0B1F3A] block">
                              Escrow: {o.escrowStatus}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* STAGED REFUND ARBITRATION */}
      {tab === 'refunds' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Staged Refund Arbitration ({refundsList.length})
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Disputed and pending claims require valid evidence verification before automated gateway reversal or manual completion.
              </p>
            </div>
          </div>

          {sortedRefunds.length === 0 ? (
            <p className="text-sm text-slate-500">No refund claims recorded yet.</p>
          ) : (
            <div className="space-y-4">
              {sortedRefunds.map((rf) => {
                const isBusy = busyAdminRefundId === rf.id;
                const isFinal = ['Refunded', 'Admin Rejected', 'Cancelled'].includes(rf.stage);
                return (
                  <div
                    key={rf.id}
                    className={`p-4 border rounded-xl text-xs space-y-3 ${
                      rf.stage === 'Disputed' ? 'border-red-300 bg-red-50/30' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-sm font-bold text-[#0B1F3A]">
                          Claim #{rf.id} · Order {rf.orderReference}
                        </span>
                        <span className="text-slate-600 ml-2">
                          Buyer: <strong>{rf.buyerName}</strong> → Seller:{' '}
                          <strong>{rf.sellerBusinessName}</strong>
                        </span>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded font-semibold text-[11px] ${
                          rf.stage === 'Refunded' || rf.stage === 'Admin Approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : rf.stage === 'Disputed' || rf.stage === 'Admin Rejected'
                              ? 'bg-red-100 text-red-800'
                              : rf.stage === 'Cancelled'
                                ? 'bg-slate-200 text-slate-700'
                                : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {rf.stage === 'Processing Paystack Refund' ? 'Processing Online Refund' : rf.stage}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="space-y-1">
                        <p>
                          <strong>Amount:</strong>{' '}
                          <span className="font-mono font-bold tabular-nums">
                            GHS {Number(rf.amountRequested).toFixed(2)}
                          </span>{' '}
                          (<span className="uppercase font-semibold">{rf.paymentGateway === 'paystack' ? 'ONLINE' : 'MANUAL'}</span>)
                        </p>
                        <p>
                          <strong>Reason Category:</strong> {rf.reasonCategory}
                        </p>
                        <p className="text-slate-700 break-words">
                          <strong>Buyer Explanation:</strong> {rf.reasonDetails}
                        </p>
                        {rf.returnAccountDetails && (
                          <p className="text-slate-700 break-words">
                            <strong>Buyer Return Account:</strong> {rf.returnAccountDetails}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        {rf.sellerResponseNote && (
                          <p className="text-slate-700 break-words">
                            <strong>Seller Response:</strong> {rf.sellerResponseNote}
                          </p>
                        )}
                        {rf.adminDecisionNote && (
                          <p className="text-[#0B1F3A] break-words">
                            <strong>Admin Ruling:</strong> {rf.adminDecisionNote}
                          </p>
                        )}
                        {rf.paystackRefundId && (
                          <p className="font-mono text-emerald-700">
                            Online Refund ID: {rf.paystackRefundId}
                            {rf.paystackRefundStatus ? ` (${rf.paystackRefundStatus})` : ''}
                          </p>
                        )}
                      </div>
                    </div>

                    {rf.events && rf.events.length > 0 && (
                      <div className="space-y-1 pl-2 border-l-2 border-slate-200">
                        {rf.events.map((ev) => (
                          <div key={ev.id} className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-600">
                            <span>
                              <strong className="text-[#0B1F3A]">
                                {ev.stage === 'Processing Paystack Refund' ? 'Processing Online Refund' : ev.stage}
                              </strong>
                              {ev.note ? ` — ${ev.note}` : ''}
                            </span>
                            <span className="text-slate-400 tabular-nums">
                              {new Date(ev.createdAt).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {!isFinal && (
                      <div className="space-y-2.5 pt-1">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            value={adminRefundNotes[rf.id] || ''}
                            onChange={(e) =>
                              setAdminRefundNotes({ ...adminRefundNotes, [rf.id]: e.target.value })
                            }
                            placeholder="Admin arbitration ruling note (min 10 chars to approve/reject)..."
                            className="px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                          />
                          {(rf.paymentGateway || 'manual') === 'manual' && (
                            <input
                              type="text"
                              value={adminManualRefs[rf.id] || ''}
                              onChange={(e) =>
                                setAdminManualRefs({ ...adminManualRefs, [rf.id]: e.target.value })
                              }
                              placeholder="Manual MoMo / Bank refund ref (for Mark Completed)"
                              className="px-3 py-2 border border-slate-300 rounded-lg bg-white font-mono text-xs"
                            />
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {rf.stage !== 'Under Admin Review' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAdminRefundDecision(rf.id, 'mark_review')}
                              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-60"
                            >
                              Mark Under Admin Review
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAdminRefundDecision(rf.id, 'approve')}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold disabled:opacity-60"
                          >
                            {rf.paymentGateway === 'paystack'
                              ? 'Approve & Execute Online Refund'
                              : 'Approve Refund Claim'}
                          </button>
                          {(rf.paymentGateway || 'manual') === 'manual' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAdminRefundDecision(rf.id, 'complete_manual')}
                              className="px-3.5 py-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white font-semibold disabled:opacity-60"
                            >
                              Confirm Manual Refund Completed
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAdminRefundDecision(rf.id, 'reject')}
                            className="px-3.5 py-1.5 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 font-semibold disabled:opacity-60"
                          >
                            Reject Claim
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* COMPLAINTS */}
      {tab === 'complaints' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#0B1F3A]">
            Marketplace Complaints & Feedback ({complaintsList.length})
          </h2>
          {complaintsList.length === 0 ? (
            <p className="text-sm text-slate-500">No complaints filed yet.</p>
          ) : (
            <div className="space-y-3">
              {complaintsList.map((c) => (
                <div key={c.id} className="p-3.5 sm:p-4 border border-slate-200 rounded-lg text-xs space-y-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong className="text-[#0B1F3A]">{c.subject}</strong>
                    <span className="font-semibold text-[#F97316]">{c.status}</span>
                  </div>
                  <p className="text-slate-600">
                    From:{' '}
                    {c.reporterRole === 'seller'
                      ? c.reporterBusinessName || getFirstName(c.reporterName)
                      : getFirstName(c.reporterName)}{' '}
                    {c.orderReference ? `· Order ${c.orderReference}` : ''}
                  </p>
                  <p className="text-slate-800 break-words">{c.message}</p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {(['Open', 'Under Review', 'Resolved', 'Closed'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/admin/complaints/${c.id}`, {
                              method: 'PATCH',
                              body: { status: st, adminNotes: `Marked ${st} by admin.` },
                            });
                            showSuccess('Complaint record updated.');
                            await loadAdminData();
                          } catch (err: any) {
                            showError(err?.message || 'Could not update complaint.');
                          }
                        }}
                        className={`min-h-[34px] px-2.5 py-1 rounded border font-semibold ${
                          c.status === st
                            ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                            : 'border-slate-300 text-slate-700'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CONTENT & POLICIES CMS */}
      {tab === 'content' && cmsContent && (
        <AdminContentManager
          faqs={cmsContent.faqs}
          contactSubmissions={cmsContent.contactSubmissions}
          reviewsModeration={cmsContent.reviewsModeration}
          policies={cmsContent.policies}
          siteInfo={cmsContent.siteInfo}
          onReload={() => loadAdminData({ preserveBanner: true })}
          onSuccess={showSuccess}
          onError={showError}
        />
      )}

      {/* PRIVATE OWNER-ONLY ADMIN ACTIVITY LOG */}
      {tab === 'oversight' && user.isMainAdmin && <AdminOversightPanel />}
    </div>
  );
}
