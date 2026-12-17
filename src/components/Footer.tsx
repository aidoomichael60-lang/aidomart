import React, { useEffect, useState } from 'react';
import { Phone, Mail, Clock } from 'lucide-react';
import { AIDOMART_CONTACT } from '../constants/assets';
import { apiRequest } from '../lib/api';
import type { PublicSiteInfo } from '../types/marketplace';
import { WhatsAppIcon } from './WhatsAppIcon';

interface FooterProps {
  onNavigate: (path: string) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  const [siteInfo, setSiteInfo] = useState<PublicSiteInfo | null>(null);

  useEffect(() => {
    apiRequest<PublicSiteInfo>('/api/marketplace/site-info')
      .then((res) => {
        if (res && res.support) setSiteInfo(res);
      })
      .catch(() => {});
  }, []);

  const contactName = siteInfo?.support?.contactName || AIDOMART_CONTACT.contactName;
  const email = siteInfo?.support?.email || AIDOMART_CONTACT.email;
  const phone = siteInfo?.support?.phone || AIDOMART_CONTACT.phone;
  const supportHours = siteInfo?.support?.supportHours || 'Monday – Saturday, 8:00 AM – 6:00 PM GMT';
  const operatingRegion = siteInfo?.support?.operatingRegion || 'Ghana (Online Multi-Vendor Marketplace)';
  const whatsappUrl = siteInfo?.support?.whatsappUrl || AIDOMART_CONTACT.whatsappUrl;

  return (
    <footer id="contact" className="w-full max-w-full overflow-x-hidden bg-[#0B1F3A] text-slate-200 border-t border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-10">
        <div>
          <span className="font-display text-xl font-extrabold tracking-tight text-white">
            AIDOO<span className="text-[#F97316]">MART</span>
          </span>
          <p className="text-sm text-slate-300 mt-3 leading-relaxed">
            A multi-vendor online marketplace connecting buyers with admin-approved independent sellers across Ghana, with transparent 10% platform commission and structured order tracking.
          </p>
          <p className="text-xs text-slate-400 mt-3">
            {operatingRegion}
          </p>
        </div>

        <div>
          <h3 className="font-display text-sm font-bold text-white mb-4">Marketplace &amp; Info</h3>
          <ul className="space-y-2 text-sm text-slate-300">
            <li>
              <button type="button" onClick={() => onNavigate('/')} className="hover:text-white transition-colors">
                Homepage
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/shop')} className="hover:text-white transition-colors">
                Shop Products
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/sellers')} className="hover:text-white transition-colors">
                Approved Sellers
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/categories')} className="hover:text-white transition-colors">
                Browse Categories
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/about')} className="hover:text-white transition-colors">
                About AIDOOMART
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/how-it-works')} className="hover:text-white transition-colors">
                How It Works
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/faq')} className="hover:text-white transition-colors">
                Frequently Asked Questions
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/customer-feedback')} className="hover:text-white transition-colors">
                Customer Feedback
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/track-order')} className="hover:text-white transition-colors">
                Track Order
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="font-display text-sm font-bold text-white mb-4">Policies &amp; Accounts</h3>
          <ul className="space-y-2 text-sm text-slate-300">
            <li>
              <button type="button" onClick={() => onNavigate('/terms')} className="hover:text-white transition-colors">
                Terms of Service
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/shipping-policy')} className="hover:text-white transition-colors">
                Shipping &amp; Delivery Policy
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/refund-policy')} className="hover:text-white transition-colors">
                Refund &amp; Returns Policy
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/privacy-policy')} className="hover:text-white transition-colors">
                Privacy Policy
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/seller-policy')} className="hover:text-white transition-colors">
                Seller Policy (10% Commission)
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/contact')} className="hover:text-white transition-colors">
                Contact Customer Support
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/register?role=seller')} className="hover:text-white transition-colors">
                Become a Verified Seller
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/login')} className="hover:text-white transition-colors">
                Account Sign In
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="font-display text-sm font-bold text-white mb-4">
            {AIDOMART_CONTACT.adminTitle}
          </h3>
          <div className="space-y-2.5 text-sm text-slate-300">
            <p className="font-medium text-white">{contactName}</p>
            <p className="flex items-center gap-2">
              <Phone className="w-4 h-4 text-[#F97316] shrink-0" />
              <a href={`tel:${phone}`} className="hover:text-white tabular-nums">
                {phone}
              </a>
            </p>
            <p className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#F97316] shrink-0" />
              <a href={`mailto:${email}`} className="hover:text-white break-all">
                {email}
              </a>
            </p>
            <p className="flex items-start gap-2 text-xs text-slate-400">
              <Clock className="w-3.5 h-3.5 text-[#F97316] shrink-0 mt-0.5" />
              <span>{supportHours}</span>
            </p>
            <div className="pt-2 flex flex-wrap gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="WhatsApp AIDOOMART Support"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0F2B4E] hover:bg-[#183C6B] border border-white/15 text-white text-xs font-semibold transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => onNavigate('/contact')}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold transition-colors"
              >
                <span>Contact Form</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
          <p>© {new Date().getFullYear()} AIDOOMART Marketplace. All rights reserved.</p>
          <p>Multi-vendor marketplace · Approved sellers · 10% platform commission</p>
        </div>
      </div>
    </footer>
  );
}
