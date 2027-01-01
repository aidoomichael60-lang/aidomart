import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  Inbox,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AdminContactSubmission,
  AdminReviewModeration,
  FaqEntry,
  PolicyDocument,
  PolicySectionItem,
} from '../types/marketplace';

interface AdminContentManagerProps {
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
  onReload: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

type SubPanel = 'contact' | 'faqs' | 'feedback' | 'policies' | 'support';

export function AdminContentManager({
  faqs,
  contactSubmissions,
  reviewsModeration,
  policies,
  siteInfo,
  onReload,
  onSuccess,
  onError,
}: AdminContentManagerProps) {
  const [subPanel, setSubPanel] = useState<SubPanel>('contact');
  const [busyKey, setBusyKey] = useState('');

  // Support settings form
  const [supportForm, setSupportForm] = useState(siteInfo);

  // Contact submission drafts
  const [contactNotes, setContactNotes] = useState<Record<number, string>>({});

  // New FAQ form
  const [newFaqCat, setNewFaqCat] = useState<'buyer' | 'seller' | 'payment'>('buyer');
  const [newFaqQuestion, setNewFaqQuestion] = useState('');
  const [newFaqAnswer, setNewFaqAnswer] = useState('');
  const [newFaqOrder, setNewFaqOrder] = useState(100);

  // Editing FAQ
  const [editingFaqId, setEditingFaqId] = useState<number | null>(null);
  const [editFaqForm, setEditFaqForm] = useState<{
    category: 'buyer' | 'seller' | 'payment';
    question: string;
    answer: string;
    sortOrder: number;
    isPublished: boolean;
  }>({
    category: 'buyer',
    question: '',
    answer: '',
    sortOrder: 100,
    isPublished: true,
  });

  // Policy editor
  const [selectedSlug, setSelectedSlug] = useState<string>(policies[0]?.slug || 'terms');
  const activePolicy = policies.find((p) => p.slug === selectedSlug) || policies[0];
  const [policyTitle, setPolicyTitle] = useState(activePolicy?.title || '');
  const [policySubtitle, setPolicySubtitle] = useState(activePolicy?.subtitle || '');
  const [policySections, setPolicySections] = useState<PolicySectionItem[]>(
    activePolicy?.sections || []
  );

  const selectPolicy = (slug: string) => {
    setSelectedSlug(slug);
    const found = policies.find((p) => p.slug === slug);
    if (found) {
      setPolicyTitle(found.title);
      setPolicySubtitle(found.subtitle);
      setPolicySections(found.sections.map((s) => ({ ...s, paragraphs: [...s.paragraphs] })));
    }
  };

  // Review moderation note
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});

  const newContactsCount = contactSubmissions.filter((c) => c.status === 'New').length;

  const handleSaveSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('support');
    try {
      await apiRequest('/api/admin/site-info', {
        method: 'PUT',
        body: supportForm,
      });
      await onReload();
      onSuccess('Public support contact & gateway notice settings updated.');
    } catch (err: any) {
      onError(err?.message || 'Unable to update support settings.');
    } finally {
      setBusyKey('');
    }
  };

  const handleUpdateContact = async (
    item: AdminContactSubmission,
    nextStatus: 'New' | 'In Progress' | 'Resolved'
  ) => {
    setBusyKey(`contact-${item.id}`);
    try {
      await apiRequest(`/api/admin/contact-submissions/${item.id}`, {
        method: 'PATCH',
        body: {
          status: nextStatus,
          adminNotes: contactNotes[item.id] ?? item.adminNotes ?? '',
        },
      });
      await onReload();
      onSuccess(`Contact inquiry #${item.id} updated to ${nextStatus}.`);
    } catch (err: any) {
      onError(err?.message || 'Could not update contact submission.');
    } finally {
      setBusyKey('');
    }
  };

  const handleAddFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('add-faq');
    try {
      await apiRequest('/api/admin/faqs', {
        method: 'POST',
        body: {
          category: newFaqCat,
          question: newFaqQuestion,
          answer: newFaqAnswer,
          sortOrder: newFaqOrder,
          isPublished: true,
        },
      });
      setNewFaqQuestion('');
      setNewFaqAnswer('');
      await onReload();
      onSuccess('New FAQ entry added.');
    } catch (err: any) {
      onError(err?.message || 'Could not add FAQ entry.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSaveFaqEdit = async (id: number) => {
    setBusyKey(`faq-${id}`);
    try {
      await apiRequest(`/api/admin/faqs/${id}`, {
        method: 'PATCH',
        body: editFaqForm,
      });
      setEditingFaqId(null);
      await onReload();
      onSuccess('FAQ entry updated.');
    } catch (err: any) {
      onError(err?.message || 'Could not update FAQ.');
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleFaqPublish = async (faq: FaqEntry) => {
    setBusyKey(`faq-toggle-${faq.id}`);
    try {
      await apiRequest(`/api/admin/faqs/${faq.id}`, {
        method: 'PATCH',
        body: { isPublished: !faq.isPublished },
      });
      await onReload();
      onSuccess(faq.isPublished ? 'FAQ unpublished.' : 'FAQ published.');
    } catch (err: any) {
      onError(err?.message || 'Could not toggle FAQ status.');
    } finally {
      setBusyKey('');
    }
  };

  const handleDeleteFaq = async (id: number) => {
    setBusyKey(`faq-del-${id}`);
    try {
      await apiRequest(`/api/admin/faqs/${id}`, { method: 'DELETE' });
      await onReload();
      onSuccess('FAQ entry deleted.');
    } catch (err: any) {
      onError(err?.message || 'Could not delete FAQ entry.');
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleReviewVisibility = async (rev: AdminReviewModeration) => {
    setBusyKey(`rev-${rev.id}`);
    try {
      await apiRequest(`/api/admin/reviews/${rev.id}/visibility`, {
        method: 'PATCH',
        body: {
          isPublicHidden: !rev.isPublicHidden,
          adminModerationNote: reviewNotes[rev.id] ?? rev.adminModerationNote ?? '',
        },
      });
      await onReload();
      onSuccess(rev.isPublicHidden ? 'Review restored to public display.' : 'Review hidden from public pages.');
    } catch (err: any) {
      onError(err?.message || 'Could not update review visibility.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSavePolicy = async () => {
    setBusyKey(`pol-save-${selectedSlug}`);
    try {
      await apiRequest(`/api/admin/policies/${selectedSlug}`, {
        method: 'PUT',
        body: {
          title: policyTitle,
          subtitle: policySubtitle,
          sections: policySections,
        },
      });
      await onReload();
      onSuccess(`${policyTitle} saved and live on the website.`);
    } catch (err: any) {
      onError(err?.message || 'Could not save policy.');
    } finally {
      setBusyKey('');
    }
  };

  const handleResetPolicy = async () => {
    setBusyKey(`pol-reset-${selectedSlug}`);
    try {
      await apiRequest(`/api/admin/policies/${selectedSlug}`, { method: 'DELETE' });
      await onReload();
      onSuccess('Policy restored to default wording.');
    } catch (err: any) {
      onError(err?.message || 'Could not reset policy.');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubPanel('contact')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${
            subPanel === 'contact'
              ? 'bg-[#0B1F3A] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Inbox className="w-3.5 h-3.5 text-[#F97316]" />
          <span>Contact Inbox ({contactSubmissions.length})</span>
          {newContactsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-[#F97316] text-white text-[10px] font-mono">
              {newContactsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubPanel('faqs')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${
            subPanel === 'faqs'
              ? 'bg-[#0B1F3A] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5 text-[#F97316]" />
          <span>FAQ Entries ({faqs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubPanel('feedback')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${
            subPanel === 'feedback'
              ? 'bg-[#0B1F3A] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Star className="w-3.5 h-3.5 text-[#F97316]" />
          <span>Customer Feedback ({reviewsModeration.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubPanel('policies')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${
            subPanel === 'policies'
              ? 'bg-[#0B1F3A] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FileText className="w-3.5 h-3.5 text-[#F97316]" />
          <span>Legal Policies</span>
        </button>

        <button
          type="button"
          onClick={() => setSubPanel('support')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${
            subPanel === 'support'
              ? 'bg-[#0B1F3A] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Phone className="w-3.5 h-3.5 text-[#F97316]" />
          <span>Public Support Info</span>
        </button>
      </div>

      {/* 1. CONTACT INBOX */}
      {subPanel === 'contact' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#0B1F3A]">
            Public Contact Form Submissions ({contactSubmissions.length})
          </h2>
          {contactSubmissions.length === 0 ? (
            <p className="text-xs sm:text-sm text-slate-500">
              No contact inquiries submitted yet.
            </p>
          ) : (
            <div className="space-y-3">
              {contactSubmissions.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-[#0B1F3A] text-sm">
                        #{item.id} · {item.subject}
                      </p>
                      <p className="text-slate-600 mt-0.5">
                        From: <strong>{item.name}</strong> ({item.email}
                        {item.phone ? ` · ${item.phone}` : ''}) ·{' '}
                        {new Date(item.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded font-semibold ${
                        item.status === 'Resolved'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : item.status === 'In Progress'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-orange-50 text-[#F97316] border border-orange-200'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <p className="text-slate-800 whitespace-pre-line bg-white p-3 rounded-lg border border-slate-200">
                    {item.message}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={contactNotes[item.id] ?? item.adminNotes ?? ''}
                      onChange={(e) =>
                        setContactNotes({ ...contactNotes, [item.id]: e.target.value })
                      }
                      placeholder="Internal admin follow-up note..."
                      className="flex-1 px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {(['New', 'In Progress', 'Resolved'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={busyKey === `contact-${item.id}`}
                          onClick={() => handleUpdateContact(item, st)}
                          className={`px-3 py-1.5 rounded-lg font-semibold border ${
                            item.status === st
                              ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. FAQ MANAGER */}
      {subPanel === 'faqs' && (
        <div className="space-y-5">
          <form
            onSubmit={handleAddFaq}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-3 text-xs"
          >
            <h2 className="font-display text-base font-bold text-[#0B1F3A]">
              Add FAQ Entry
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category</label>
                <select
                  value={newFaqCat}
                  onChange={(e) => setNewFaqCat(e.target.value as 'buyer' | 'seller' | 'payment')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="buyer">Buyer Questions</option>
                  <option value="seller">Seller Questions</option>
                  <option value="payment">Payment Questions</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Question</label>
                <input
                  type="text"
                  required
                  value={newFaqQuestion}
                  onChange={(e) => setNewFaqQuestion(e.target.value)}
                  placeholder="Enter clear FAQ question..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Answer</label>
              <textarea
                rows={3}
                required
                value={newFaqAnswer}
                onChange={(e) => setNewFaqAnswer(e.target.value)}
                placeholder="Write truthful platform answer matching AIDOOMART rules..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label className="font-semibold text-slate-700">Display Order:</label>
                <input
                  type="number"
                  value={newFaqOrder}
                  onChange={(e) => setNewFaqOrder(Number(e.target.value))}
                  className="w-20 px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={busyKey === 'add-faq'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add FAQ</span>
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-3 text-xs">
            <h3 className="font-display text-base font-bold text-[#0B1F3A]">
              Published &amp; Draft FAQ Items ({faqs.length})
            </h3>
            <div className="space-y-3">
              {faqs.map((f) => {
                const isEditing = editingFaqId === f.id;
                return (
                  <div key={f.id} className="p-3.5 rounded-xl border border-slate-200 space-y-2">
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select
                            value={editFaqForm.category}
                            onChange={(e) =>
                              setEditFaqForm({
                                ...editFaqForm,
                                category: e.target.value as 'buyer' | 'seller' | 'payment',
                              })
                            }
                            className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                          >
                            <option value="buyer">Buyer</option>
                            <option value="seller">Seller</option>
                            <option value="payment">Payment</option>
                          </select>
                          <input
                            type="text"
                            value={editFaqForm.question}
                            onChange={(e) =>
                              setEditFaqForm({ ...editFaqForm, question: e.target.value })
                            }
                            className="sm:col-span-2 px-2.5 py-2 border border-slate-300 rounded-lg"
                          />
                        </div>
                        <textarea
                          rows={3}
                          value={editFaqForm.answer}
                          onChange={(e) =>
                            setEditFaqForm({ ...editFaqForm, answer: e.target.value })
                          }
                          className="w-full px-2.5 py-2 border border-slate-300 rounded-lg"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyKey === `faq-${f.id}`}
                            onClick={() => handleSaveFaqEdit(f.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#0B1F3A] text-white font-semibold"
                          >
                            Save Changes
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingFaqId(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <span className="uppercase text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 mr-2">
                              {f.category}
                            </span>
                            <strong className="text-[#0B1F3A] text-sm">{f.question}</strong>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleFaqPublish(f)}
                              className={`px-2.5 py-1 rounded font-semibold border ${
                                f.isPublished
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-300'
                              }`}
                            >
                              {f.isPublished ? 'Published' : 'Hidden'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFaqId(f.id);
                                setEditFaqForm({
                                  category: f.category,
                                  question: f.question,
                                  answer: f.answer,
                                  sortOrder: f.sortOrder,
                                  isPublished: Boolean(f.isPublished),
                                });
                              }}
                              className="px-2.5 py-1 rounded border border-slate-300 text-[#0B1F3A] font-semibold hover:bg-slate-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `faq-del-${f.id}`}
                              onClick={() => handleDeleteFaq(f.id)}
                              aria-label="Delete FAQ"
                              className="p-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="text-slate-600 leading-relaxed">{f.answer}</p>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 3. CUSTOMER FEEDBACK MODERATION */}
      {subPanel === 'feedback' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 text-xs">
          <div>
            <h2 className="font-display text-base font-bold text-[#0B1F3A]">
              Customer Feedback Moderation ({reviewsModeration.length})
            </h2>
            <p className="text-slate-600 mt-0.5">
              Only genuine verified-purchase buyer reviews appear here. Administrators may hide abusive or spam reviews from public pages without fabricating or altering buyer ratings.
            </p>
          </div>
          {reviewsModeration.length === 0 ? (
            <p className="text-slate-500">No verified customer product reviews submitted yet.</p>
          ) : (
            <div className="space-y-3">
              {reviewsModeration.map((rev) => (
                <div key={rev.id} className="p-4 rounded-xl border border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-[#0B1F3A] text-sm">
                        {rev.productTitle} · {rev.rating}/5 Stars
                      </p>
                      <p className="text-slate-600">
                        Buyer: <strong>{rev.buyerName}</strong> · Seller: {rev.sellerBusinessName} ·{' '}
                        {new Date(rev.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {(rev.openReportCount || 0) > 0 && (
                        <span className="px-2.5 py-1 rounded font-bold bg-red-600 text-white">
                          {rev.openReportCount} Report{rev.openReportCount === 1 ? '' : 's'}
                        </span>
                      )}
                      <span
                        className={`px-2.5 py-1 rounded font-semibold ${
                          rev.isPublicHidden
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {rev.isPublicHidden ? 'Hidden from Public' : 'Visible Publicly'}
                      </span>
                    </div>
                  </div>
                  {(rev.openReportCount || 0) > 0 && rev.reportReasons && (
                    <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 font-medium">
                      Reported for: {rev.reportReasons}
                    </p>
                  )}
                  <p className="text-slate-800 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    {rev.comment}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={reviewNotes[rev.id] ?? rev.adminModerationNote ?? ''}
                      onChange={(e) =>
                        setReviewNotes({ ...reviewNotes, [rev.id]: e.target.value })
                      }
                      placeholder="Optional moderation note..."
                      className="flex-1 px-3 py-2 border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      disabled={busyKey === `rev-${rev.id}`}
                      onClick={() => handleToggleReviewVisibility(rev)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-[#0B1F3A]"
                    >
                      {rev.isPublicHidden ? (
                        <>
                          <Eye className="w-3.5 h-3.5 text-emerald-700" />
                          <span>Restore to Public Feedback</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5 text-red-700" />
                          <span>Hide from Public Feedback</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. LEGAL POLICIES EDITOR */}
      {subPanel === 'policies' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Edit Legal &amp; Compliance Policies
              </h2>
              <p className="text-slate-600 mt-0.5">
                Customize section headings or paragraphs cleanly, or reset back to canonical compliance text at any time.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {policies.map((p) => (
                <button
                  key={p.slug}
                  type="button"
                  onClick={() => selectPolicy(p.slug)}
                  className={`px-3 py-1.5 rounded-lg font-semibold ${
                    selectedSlug === p.slug
                      ? 'bg-[#0B1F3A] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {p.title}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Page Title</label>
              <input
                type="text"
                value={policyTitle}
                onChange={(e) => setPolicyTitle(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Subtitle</label>
              <input
                type="text"
                value={policySubtitle}
                onChange={(e) => setPolicySubtitle(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
            {policySections.map((sec, sIdx) => (
              <div key={sIdx} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <input
                  type="text"
                  value={sec.heading}
                  onChange={(e) => {
                    const next = [...policySections];
                    next[sIdx] = { ...next[sIdx], heading: e.target.value };
                    setPolicySections(next);
                  }}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold text-[#0B1F3A]"
                />
                <textarea
                  rows={3}
                  value={sec.paragraphs.join('\n\n')}
                  onChange={(e) => {
                    const next = [...policySections];
                    next[sIdx] = {
                      ...next[sIdx],
                      paragraphs: e.target.value
                        .split(/\n{2,}/)
                        .map((x) => x.trim())
                        .filter(Boolean),
                    };
                    setPolicySections(next);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white leading-relaxed"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2.5 pt-2 border-t border-slate-200">
            <button
              type="button"
              disabled={busyKey === `pol-save-${selectedSlug}`}
              onClick={handleSavePolicy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white font-semibold"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save &amp; Publish Policy</span>
            </button>
            <button
              type="button"
              disabled={busyKey === `pol-reset-${selectedSlug}`}
              onClick={handleResetPolicy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset to Compliance Default</span>
            </button>
          </div>
        </div>
      )}

      {/* 5. PUBLIC SUPPORT INFO */}
      {subPanel === 'support' && (
        <form
          onSubmit={handleSaveSupport}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#F97316]" />
            <h2 className="font-display text-base font-bold text-[#0B1F3A]">
              Public Support Contact &amp; Compliance Info
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Primary Contact Name</label>
              <input
                type="text"
                required
                value={supportForm.contactName}
                onChange={(e) => setSupportForm({ ...supportForm, contactName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Support Email</label>
              <input
                type="email"
                required
                value={supportForm.email}
                onChange={(e) => setSupportForm({ ...supportForm, email: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Support Phone</label>
              <input
                type="text"
                required
                value={supportForm.phone}
                onChange={(e) => setSupportForm({ ...supportForm, phone: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">WhatsApp Number</label>
              <input
                type="text"
                value={supportForm.whatsappDisplay}
                onChange={(e) =>
                  setSupportForm({ ...supportForm, whatsappDisplay: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Support Hours</label>
              <input
                type="text"
                value={supportForm.supportHours}
                onChange={(e) => setSupportForm({ ...supportForm, supportHours: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Operating Region</label>
              <input
                type="text"
                value={supportForm.operatingRegion}
                onChange={(e) =>
                  setSupportForm({ ...supportForm, operatingRegion: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Public Payment Gateway Notice</label>
            <textarea
              rows={2}
              value={supportForm.publicGatewayNotice}
              onChange={(e) =>
                setSupportForm({ ...supportForm, publicGatewayNotice: e.target.value })
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={busyKey === 'support'}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white font-semibold"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Public Support Details</span>
          </button>
        </form>
      )}
    </div>
  );
}
