import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Globe,
  Mail,
  MapPin,
  Phone,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { AIDOMART_CONTACT } from '../constants/assets';
import { apiRequest } from '../lib/api';
import type { PublicSiteInfo } from '../types/marketplace';
import { WhatsAppIcon } from '../components/WhatsAppIcon';

interface ContactPageProps {
  onNavigate: (path: string) => void;
}

export function ContactPage({ onNavigate }: ContactPageProps) {
  const [siteInfo, setSiteInfo] = useState<PublicSiteInfo | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [websiteTrap, setWebsiteTrap] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedRefId, setSubmittedRefId] = useState<number | null>(null);
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    apiRequest<PublicSiteInfo>('/api/marketplace/site-info')
      .then(setSiteInfo)
      .catch(() => {});
  }, []);

  const support = siteInfo?.support || {
    adminTitle: AIDOMART_CONTACT.adminTitle,
    contactName: AIDOMART_CONTACT.contactName,
    email: AIDOMART_CONTACT.email,
    phone: AIDOMART_CONTACT.phone,
    whatsappDisplay: AIDOMART_CONTACT.whatsappDisplay,
    whatsappUrl: AIDOMART_CONTACT.whatsappUrl,
    supportHours: 'Monday – Saturday, 8:00 AM – 6:00 PM GMT',
    operatingRegion: 'Ghana (Online Multi-Vendor Marketplace)',
    publicGatewayNotice: '',
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');
    setSubmitting(true);

    try {
      const res = await apiRequest<{
        ok: boolean;
        submissionId: number;
        message: string;
      }>('/api/marketplace/contact', {
        method: 'POST',
        body: {
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          subject: subject.trim(),
          message: message.trim(),
          website: websiteTrap,
        },
      });
      setSubmittedRefId(res.submissionId);
      setSuccessMessage(res.message);
      setName('');
      setEmail('');
      setPhone('');
      setSubject('');
      setMessage('');
    } catch (err: any) {
      setError(err?.message || 'Unable to send your message right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-full overflow-x-clip">
      <section className="bg-[#0B1F3A] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-4">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-[#F97316]">
            Customer &amp; Seller Support
          </span>
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold">
            Contact AIDOOMART
          </h1>
          <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
            Reach the AIDOOMART Customer Support team for order assistance, seller onboarding verification inquiries, refund disputes, or compliance support.
          </p>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Direct Contact Information */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
              {support.adminTitle}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Primary Marketplace Contact: <strong className="text-[#0B1F3A]">{support.contactName}</strong>
            </p>

            <div className="space-y-3 text-sm text-slate-700 pt-1">
              <div className="flex items-start gap-3">
                <Mail className="w-4 h-4 text-[#F97316] shrink-0 mt-1" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-500">Customer Support Email</p>
                  <a
                    href={`mailto:${support.email}`}
                    className="font-medium text-[#0B1F3A] hover:text-[#F97316] break-all"
                  >
                    {support.email}
                  </a>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Phone className="w-4 h-4 text-[#F97316] shrink-0 mt-1" />
                <div>
                  <p className="text-xs font-semibold text-slate-500">Telephone Support</p>
                  <a
                    href={`tel:${support.phone}`}
                    className="font-medium text-[#0B1F3A] hover:text-[#F97316] tabular-nums"
                  >
                    {support.phone}
                  </a>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Clock className="w-4 h-4 text-[#F97316] shrink-0 mt-1" />
                <div>
                  <p className="text-xs font-semibold text-slate-500">Support Availability</p>
                  <p className="text-xs sm:text-sm text-slate-700">{support.supportHours}</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <MapPin className="w-4 h-4 text-[#F97316] shrink-0 mt-1" />
                <div>
                  <p className="text-xs font-semibold text-slate-500">Marketplace Operations</p>
                  <p className="text-xs sm:text-sm text-slate-700">{support.operatingRegion}</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Globe className="w-4 h-4 text-[#F97316] shrink-0 mt-1" />
                <div className="text-xs text-slate-600 space-y-0.5">
                  <p className="font-semibold text-slate-500">Marketplace Web Portal</p>
                  <p className="font-medium text-[#0B1F3A] break-all">
                    {typeof window !== 'undefined' ? window.location.host : 'AIDOOMART Online Marketplace'}
                  </p>
                </div>
              </div>
            </div>

            {support.whatsappUrl && (
              <div className="pt-3 border-t border-slate-100">
                <a
                  href={support.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white text-xs font-semibold transition-colors"
                >
                  <WhatsAppIcon className="w-4 h-4 shrink-0" />
                  <span>Chat on WhatsApp ({support.whatsappDisplay})</span>
                </a>
              </div>
            )}
          </div>

          <div className="bg-slate-100 border border-slate-200 rounded-xl p-5 space-y-2.5 text-xs text-slate-700">
            <div className="flex items-center gap-2 font-bold text-[#0B1F3A]">
              <ShieldCheck className="w-4 h-4 text-[#F97316]" />
              <span>Helpful Quick Links</span>
            </div>
            <p>
              Looking for an immediate answer on order tracking, seller vetting, or refunds?
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('/track-order')}
                className="px-3 py-1.5 rounded-md bg-white border border-slate-300 text-[#0B1F3A] font-semibold hover:border-[#F97316]"
              >
                Track an Order
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/faq')}
                className="px-3 py-1.5 rounded-md bg-white border border-slate-300 text-[#0B1F3A] font-semibold hover:border-[#F97316]"
              >
                FAQ
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/refund-policy')}
                className="px-3 py-1.5 rounded-md bg-white border border-slate-300 text-[#0B1F3A] font-semibold hover:border-[#F97316]"
              >
                Refund Policy
              </button>
            </div>
          </div>
        </div>

        {/* Contact Form */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0B1F3A]">
              Send Us a Message
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              All inquiries are logged securely for AIDOOMART Administrator follow-up. Include your Order Code (e.g., AM-XXXX) if asking about an order.
            </p>
          </div>

          {successMessage ? (
            <div className="p-5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-display text-base font-bold text-[#0B1F3A]">
                    Inquiry Received{submittedRefId ? ` (Ref #${submittedRefId})` : ''}
                  </p>
                  <p className="text-xs sm:text-sm text-emerald-900 leading-relaxed">
                    {successMessage}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSubmittedRefId(null);
                  setSuccessMessage('');
                }}
                className="px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#122E53] text-white text-xs font-semibold"
              >
                Send Another Inquiry
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Anti-spam honeypot hidden from human visitors */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="contact-website-trap">Website</label>
                <input
                  id="contact-website-trap"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={websiteTrap}
                  onChange={(e) => setWebsiteTrap(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="contact-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                  />
                </div>
                <div>
                  <label htmlFor="contact-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address *
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="contact-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                    Phone Number (Optional)
                  </label>
                  <input
                    id="contact-phone"
                    type="tel"
                    maxLength={32}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. 0200000000"
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                  />
                </div>
                <div>
                  <label htmlFor="contact-subject" className="block text-xs font-semibold text-slate-700 mb-1">
                    Subject *
                  </label>
                  <input
                    id="contact-subject"
                    type="text"
                    required
                    minLength={3}
                    maxLength={160}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Order inquiry, seller application, refund..."
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="contact-message" className="block text-xs font-semibold text-slate-700 mb-1">
                  Message *
                </label>
                <textarea
                  id="contact-message"
                  rows={5}
                  required
                  minLength={10}
                  maxLength={3000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe how we can assist you (at least 10 characters)..."
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                />
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-2 w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'Sending Message...' : 'Submit Message'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
