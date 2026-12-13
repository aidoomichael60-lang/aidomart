import { Router } from 'express';
import type { Request, Response } from 'express';
import { db, createNotification, recordActivityLog } from '../db.ts';
import {
  escapeHtml,
  isSafePublicUploadPath,
  parsePositiveIntId,
  safeTimingEqual,
  sanitizeText,
} from '../security.ts';
import { sendAdminAlertEmail, sendTransactionalEmail } from '../email.ts';
import {
  getAppBaseUrl,
  maybeMultipart,
  PRIVATE_UPLOAD_DIR,
  privateDocUpload,
  PUBLIC_UPLOAD_DIR,
  publicImageUpload,
  requireAuth,
  requireRole,
  saveBase64Files,
} from '../middleware.ts';
import {
  createRefund,
  generateDeliveryPin,
  isPaystackConfigured,
  PLATFORM_FEE_PERCENT,
  resolveBankAccount,
  SELLER_AGREEMENT_VERSION,
  upsertSellerSubaccount,
} from '../paystack.ts';

export const sellerRouter = Router();

sellerRouter.use(requireAuth, requireRole('seller'));

function getSellerProfileRow(userId: number) {
  return db
    .prepare(
      `SELECT sp.*, u2.full_name AS reviewed_by_name
       FROM seller_profiles sp
       LEFT JOIN users u2 ON u2.id = sp.reviewed_by_id
       WHERE sp.user_id = ?`
    )
    .get(userId) as Record<string, any> | undefined;
}

function formatSellerProfile(profile: Record<string, any>) {
  return {
    id: profile.id,
    userId: profile.user_id,
    legalName: profile.legal_name,
    businessName: profile.business_name,
    email: profile.email,
    phone: profile.phone,
    description: profile.description,
    categories: JSON.parse(profile.categories_json || '[]'),
    physicalAddress: profile.physical_address,
    locationCity: profile.location_city,
    deliveryPickupNotes: profile.delivery_pickup_notes,
    storefrontImage: profile.storefront_image,
    businessPhotos: JSON.parse(profile.business_photos_json || '[]'),
    applicationStatus: profile.application_status,
    verifiedBadge: Boolean(profile.verified_badge),
    adminFeedback: profile.admin_feedback,
    physicalInspectionConducted: Boolean(profile.physical_inspection_conducted),
    physicalInspectionDate: profile.physical_inspection_date,
    physicalInspectionNotes: profile.physical_inspection_notes,
    reviewedByName: profile.reviewed_by_name,
    reviewedAt: profile.reviewed_at,
    paymentSettings: {
      momoEnabled: Boolean(profile.momo_enabled),
      momoProvider: profile.momo_provider || '',
      momoAccountName: profile.momo_account_name || '',
      momoNumber: profile.momo_number || '',
      momoInstructions: profile.momo_instructions || '',
      bankEnabled: Boolean(profile.bank_enabled),
      bankName: profile.bank_name || '',
      bankAccountName: profile.bank_account_name || '',
      bankAccountNumber: profile.bank_account_number || '',
      bankBranch: profile.bank_branch || '',
      bankInstructions: profile.bank_instructions || '',
    },
    paystackSubaccountCode: profile.paystack_subaccount_code || '',
    paystackSettlementBankCode: profile.paystack_settlement_bank_code || '',
    paystackSettlementAccountNumber: profile.paystack_settlement_account_number || '',
    paystackAccountName: profile.paystack_account_name || '',
    paystackSettlementType: profile.paystack_settlement_type || '',
    paystackVerified: Boolean(profile.paystack_verified),
    paystackLastSyncedAt: profile.paystack_last_synced_at || null,
    paystackError: profile.paystack_error || null,
    agreementAccepted: Boolean(profile.agreement_accepted),
    agreementVersion: profile.agreement_version || '',
    agreementAcceptedAt: profile.agreement_accepted_at || null,
    createdAt: profile.created_at,
    updatedAt: profile.updated_at,
  };
}

sellerRouter.get('/dashboard', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const profile = getSellerProfileRow(sellerId);
  if (!profile) {
    return res.status(404).json({ error: 'Seller profile not found.' });
  }

  const auditLogs = db
    .prepare(
      `SELECT sal.id, sal.action, sal.previous_status AS previousStatus, sal.new_status AS newStatus,
              sal.verified_badge_state AS verifiedBadgeState,
              sal.physical_inspection_conducted AS physicalInspectionConducted,
              sal.notes, sal.created_at AS createdAt, u.full_name AS actorName
       FROM seller_audit_logs sal
       JOIN users u ON u.id = sal.actor_user_id
       WHERE sal.seller_profile_id = ?
       ORDER BY sal.created_at DESC, sal.id DESC`
    )
    .all(profile.id);

  const documents = db
    .prepare(
      `SELECT id, original_name AS originalName, mime_type AS mimeType, size_bytes AS sizeBytes,
              doc_type AS docType, uploaded_at AS uploadedAt
       FROM seller_documents WHERE seller_profile_id = ? ORDER BY uploaded_at DESC`
    )
    .all(profile.id);

  // Genuine database analytics (never fabricated!)
  const stats = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM products WHERE seller_id = ?) AS totalProducts,
        (SELECT COUNT(*) FROM products WHERE seller_id = ? AND published = 1 AND moderated_reason IS NULL) AS publishedProducts,
        (SELECT COUNT(*) FROM orders WHERE seller_id = ?) AS totalOrders,
        (SELECT COUNT(*) FROM orders WHERE seller_id = ? AND order_status = 'Pending Seller Confirmation') AS pendingOrders,
        (SELECT COUNT(*) FROM payments WHERE seller_id = ? AND status = 'Payment Reported — Awaiting Seller Verification') AS pendingPaymentVerifications,
        (SELECT COALESCE(SUM(amount_confirmed), 0) FROM payments WHERE seller_id = ? AND status = 'Payment Confirmed') AS confirmedSalesTotal,
        (SELECT COALESCE(SUM(CASE WHEN seller_payout_amount > 0 THEN seller_payout_amount ELSE COALESCE(amount_confirmed, 0) * 0.9 END), 0) FROM payments WHERE seller_id = ? AND status = 'Payment Confirmed') AS sellerNetSalesTotal,
        (SELECT COALESCE(SUM(platform_fee_amount), 0) FROM payments WHERE seller_id = ? AND status = 'Payment Confirmed') AS platformFeeTotal,
        (SELECT COUNT(*) FROM refund_requests WHERE seller_id = ? AND stage IN ('Requested', 'Under Seller Review')) AS pendingRefundRequests`
    )
    .get(sellerId, sellerId, sellerId, sellerId, sellerId, sellerId, sellerId, sellerId, sellerId) as Record<
    string,
    number
  >;

  const ordersByStatus = db
    .prepare(
      `SELECT order_status AS status, COUNT(*) AS count
       FROM orders WHERE seller_id = ?
       GROUP BY order_status`
    )
    .all(sellerId);

  return res.json({
    profile: formatSellerProfile(profile),
    documents,
    auditLogs,
    analytics: {
      ...stats,
      ordersByStatus,
    },
  });
});

sellerRouter.post('/agreement/accept', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const profile = getSellerProfileRow(sellerId);
  if (!profile) {
    return res.status(404).json({ error: 'Seller profile not found.' });
  }
  if (req.body?.accepted !== true) {
    return res.status(400).json({
      error: 'Please check the box confirming you accept the AIDOOMART Seller Platform Agreement.',
    });
  }

  const clientIp = sanitizeText(
    (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || req.socket.remoteAddress || '',
    80
  );
  const acceptedAt = new Date().toISOString();

  db.transaction(() => {
    db.prepare(
      `UPDATE seller_profiles
       SET agreement_accepted = 1,
           agreement_version = ?,
           agreement_accepted_at = ?,
           agreement_accepted_ip = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(SELLER_AGREEMENT_VERSION, acceptedAt, clientIp, profile.id);

    db.prepare(
      `INSERT INTO seller_audit_logs (
        seller_profile_id, actor_user_id, action, previous_status, new_status,
        verified_badge_state, physical_inspection_conducted, notes
      ) VALUES (?, ?, 'Seller Agreement Accepted', ?, ?, ?, ?, ?)`
    ).run(
      profile.id,
      sellerId,
      profile.application_status,
      profile.application_status,
      profile.verified_badge,
      profile.physical_inspection_conducted,
      `Accepted Seller Platform Agreement v${SELLER_AGREEMENT_VERSION} (10% flat platform commission & refund policy) from IP ${clientIp || 'unknown'}.`
    );

    recordActivityLog({
      actorUserId: sellerId,
      actorEmail: profile.email,
      actorRole: 'seller',
      eventType: 'seller_agreement_accepted',
      summary: `${profile.business_name} accepted AIDOOMART Seller Platform Agreement v${SELLER_AGREEMENT_VERSION}`,
      details: `IP: ${clientIp || 'unknown'}`,
    });
  })();

  const refreshed = getSellerProfileRow(sellerId);
  return res.json({
    message: 'Seller Platform Agreement accepted and recorded.',
    profile: refreshed ? formatSellerProfile(refreshed) : null,
  });
});

sellerRouter.put('/application', async (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const profile = getSellerProfileRow(sellerId);
  if (!profile) {
    return res.status(404).json({ error: 'Seller profile not found.' });
  }

  const legalName = sanitizeText(req.body?.legalName, 120) || profile.legal_name;
  const businessName = sanitizeText(req.body?.businessName, 140) || profile.business_name;
  const phone = sanitizeText(req.body?.phone, 40) || profile.phone;
  const description = sanitizeText(req.body?.description, 1200);
  const physicalAddress = sanitizeText(req.body?.physicalAddress, 250);
  const locationCity = sanitizeText(req.body?.locationCity, 100);
  const deliveryPickupNotes = sanitizeText(req.body?.deliveryPickupNotes, 500);
  const categories = Array.isArray(req.body?.categories)
    ? req.body.categories.map((c: unknown) => sanitizeText(c, 60)).filter(Boolean)
    : JSON.parse(profile.categories_json || '[]');
  const submitForReview = Boolean(req.body?.submitForReview);
  const acceptAgreementNow = Boolean(req.body?.agreementAccepted);

  let newStatus = profile.application_status;
  if (submitForReview) {
    const missing: string[] = [];
    if (!legalName) missing.push('Legal Name');
    if (!businessName) missing.push('Business Name');
    if (!phone) missing.push('Telephone Number');
    if (!physicalAddress) missing.push('Physical Business Address');
    if (!locationCity) missing.push('City / Region');
    if (!description) missing.push('Business Description');
    if (missing.length > 0) {
      return res.status(400).json({
        error: `Please complete these required fields before submitting for approval: ${missing.join(', ')}.`,
      });
    }
    if (!profile.agreement_accepted && !acceptAgreementNow) {
      return res.status(400).json({
        error: 'Please accept the AIDOOMART Seller Platform Agreement before submitting for Admin approval.',
      });
    }
    if (['Draft', 'Additional Information Required', 'Rejected'].includes(profile.application_status)) {
      newStatus = 'Pending Review';
    }
  }

  const clientIp = sanitizeText(
    (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || req.socket.remoteAddress || '',
    80
  );
  const nextAgreementAccepted = profile.agreement_accepted || acceptAgreementNow ? 1 : 0;
  const nextAgreementVersion = nextAgreementAccepted
    ? profile.agreement_version || SELLER_AGREEMENT_VERSION
    : '';
  const nextAgreementAcceptedAt = nextAgreementAccepted
    ? profile.agreement_accepted_at || new Date().toISOString()
    : null;
  const nextAgreementIp = nextAgreementAccepted ? profile.agreement_accepted_ip || clientIp : '';

  db.transaction(() => {
    db.prepare(
      `UPDATE seller_profiles
       SET legal_name = ?, business_name = ?, phone = ?, description = ?,
           categories_json = ?, physical_address = ?, location_city = ?,
           delivery_pickup_notes = ?, application_status = ?,
           agreement_accepted = ?, agreement_version = ?, agreement_accepted_at = ?, agreement_accepted_ip = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      legalName,
      businessName,
      phone,
      description,
      JSON.stringify(categories),
      physicalAddress,
      locationCity,
      deliveryPickupNotes,
      newStatus,
      nextAgreementAccepted,
      nextAgreementVersion,
      nextAgreementAcceptedAt,
      nextAgreementIp,
      profile.id
    );

    db.prepare(`UPDATE users SET full_name = ?, phone = ? WHERE id = ?`).run(
      legalName,
      phone || null,
      sellerId
    );

    if (newStatus !== profile.application_status) {
      db.prepare(
        `INSERT INTO seller_audit_logs (seller_profile_id, actor_user_id, action, previous_status, new_status, verified_badge_state, physical_inspection_conducted, notes)
         VALUES (?, ?, 'Seller Application Submitted', ?, ?, ?, ?, 'Seller submitted updated application details for admin review.')`
      ).run(
        profile.id,
        sellerId,
        profile.application_status,
        newStatus,
        profile.verified_badge,
        profile.physical_inspection_conducted
      );
    } else {
      db.prepare(
        `INSERT INTO seller_audit_logs (seller_profile_id, actor_user_id, action, previous_status, new_status, verified_badge_state, physical_inspection_conducted, notes)
         VALUES (?, ?, 'Seller Application Updated', ?, ?, ?, ?, 'Seller updated business profile & verification details.')`
      ).run(
        profile.id,
        sellerId,
        profile.application_status,
        newStatus,
        profile.verified_badge,
        profile.physical_inspection_conducted
      );
    }
  })();

  recordActivityLog({
    actorUserId: sellerId,
    actorEmail: profile.email,
    actorRole: 'seller',
    eventType: submitForReview ? 'seller_application_submitted' : 'seller_application_saved',
    summary: submitForReview
      ? `${businessName} submitted their seller application for Admin approval`
      : `${businessName} saved business profile changes`,
    details: `Status: ${newStatus}`,
  });

  if (submitForReview && newStatus === 'Pending Review') {
    const admins = db.prepare(`SELECT id FROM users WHERE role = 'admin'`).all() as Array<{ id: number }>;
    for (const admin of admins) {
      createNotification({
        userId: admin.id,
        title: 'Seller Application Submitted for Review',
        message: `${businessName} (${legalName}) submitted their seller application for approval.`,
        link: '/admin?tab=sellers',
        type: 'seller_application',
      });
    }

    const baseUrl = getAppBaseUrl(req);
    await sendTransactionalEmail({
      toEmail: profile.email,
      toName: businessName,
      subject: 'AIDOOMART Seller Application Received',
      eventType: 'seller_application_submitted',
      headline: 'Seller Application Submitted for Review',
      bodyHtml: `<p>Your seller application for <strong>${escapeHtml(businessName)}</strong> is now marked <strong>Pending Review</strong>. An AIDOOMART administrator will review your business information and supporting documents.</p>`,
    }).catch(() => {});

    await sendAdminAlertEmail({
      subject: `AIDOOMART Admin Alert: Seller Ready for Approval — ${businessName}`,
      eventType: 'admin_seller_submitted_review',
      headline: 'Seller Application Submitted for Review',
      bodyHtml: `
        <p>A seller has submitted or updated their application and is waiting for your approval:</p>
        <div style="margin:16px 0;padding:14px 16px;background-color:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;font-size:13px;color:#1E293B;line-height:1.7;">
          <strong>Business Name:</strong> ${escapeHtml(businessName)}<br/>
          <strong>Legal Name:</strong> ${escapeHtml(legalName)}<br/>
          <strong>Email:</strong> ${escapeHtml(profile.email)}<br/>
          <strong>Phone:</strong> ${escapeHtml(phone || 'Not provided')}<br/>
          <strong>Address:</strong> ${escapeHtml([physicalAddress, locationCity].filter(Boolean).join(', ') || 'Not provided')}
        </div>
      `,
      ctaLabel: 'Review & Approve Seller',
      ctaUrl: `${baseUrl}/admin?tab=sellers`,
    });
  }

  const refreshed = getSellerProfileRow(sellerId);
  return res.json({
    message: submitForReview
      ? 'Application saved and submitted for Administrator approval.'
      : 'Seller draft saved.',
    applicationStatus: newStatus,
    profile: refreshed ? formatSellerProfile(refreshed) : null,
  });
});

sellerRouter.post(
  '/application/documents',
  maybeMultipart(privateDocUpload.array('documents', 6)),
  (req: Request, res: Response) => {
    const sellerId = req.authUser!.id;
    const profile = getSellerProfileRow(sellerId);
    if (!profile) return res.status(404).json({ error: 'Seller profile not found.' });

    const multipartFiles = (req.files as Express.Multer.File[]) || [];
    const savedList =
      multipartFiles.length > 0
        ? multipartFiles.map((f) => ({
            filename: f.filename,
            originalName: f.originalname.slice(0, 180),
            mimeType: f.mimetype,
            sizeBytes: f.size,
          }))
        : saveBase64Files(req.body?.files, {
            kind: 'document',
            destDir: PRIVATE_UPLOAD_DIR,
            maxFiles: 6,
            maxFileBytes: 8 * 1024 * 1024,
          });

    if (savedList.length === 0) {
      return res.status(400).json({ error: 'Please select at least one valid JPG, PNG, WebP, or PDF file.' });
    }

    const docType = sanitizeText(req.body?.docType, 60) || 'supporting_document';
    const insertDoc = db.prepare(
      `INSERT INTO seller_documents (seller_profile_id, original_name, stored_path, mime_type, size_bytes, doc_type)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    for (const file of savedList) {
      insertDoc.run(profile.id, file.originalName, file.filename, file.mimeType, file.sizeBytes, docType);
    }

    db.prepare(
      `INSERT INTO seller_audit_logs (seller_profile_id, actor_user_id, action, previous_status, new_status, verified_badge_state, physical_inspection_conducted, notes)
       VALUES (?, ?, 'Verification Documents Uploaded', ?, ?, ?, ?, ?)`
    ).run(
      profile.id,
      sellerId,
      profile.application_status,
      profile.application_status,
      profile.verified_badge,
      profile.physical_inspection_conducted,
      `Uploaded ${savedList.length} verification document(s): ${savedList.map((f) => f.originalName).join(', ').slice(0, 200)}`
    );

    recordActivityLog({
      actorUserId: sellerId,
      actorEmail: profile.email,
      actorRole: 'seller',
      eventType: 'seller_docs_uploaded',
      summary: `${profile.business_name} uploaded ${savedList.length} verification document(s)`,
    });

    return res.status(201).json({
      message: `${savedList.length} verification document(s) uploaded for administrator review.`,
    });
  }
);

sellerRouter.post(
  '/profile/photos',
  maybeMultipart(publicImageUpload.array('photos', 5)),
  (req: Request, res: Response) => {
    const sellerId = req.authUser!.id;
    const profile = getSellerProfileRow(sellerId);
    if (!profile) return res.status(404).json({ error: 'Seller profile not found.' });

    const kind = req.body?.kind === 'storefront' ? 'storefront' : 'business';
    const existingUrl = sanitizeText(req.body?.existingUrl, 300);

    if (kind === 'storefront' && existingUrl && isSafePublicUploadPath(existingUrl)) {
      db.prepare(`UPDATE seller_profiles SET storefront_image = ?, updated_at = datetime('now') WHERE id = ?`).run(
        existingUrl,
        profile.id
      );
      recordActivityLog({
        actorUserId: sellerId,
        actorEmail: profile.email,
        actorRole: 'seller',
        eventType: 'seller_photo_updated',
        summary: `${profile.business_name} set a new storefront profile picture`,
      });
      const refreshed = getSellerProfileRow(sellerId);
      return res.json({
        message: 'Storefront profile picture updated.',
        storefrontImage: existingUrl,
        profile: refreshed ? formatSellerProfile(refreshed) : null,
      });
    }

    const multipartFiles = (req.files as Express.Multer.File[]) || [];
    const savedList =
      multipartFiles.length > 0
        ? multipartFiles.map((f) => ({ filename: f.filename }))
        : saveBase64Files(req.body?.files, {
            kind: 'image',
            destDir: PUBLIC_UPLOAD_DIR,
            maxFiles: 5,
            maxFileBytes: 10 * 1024 * 1024,
          });

    if (savedList.length === 0) {
      return res.status(400).json({ error: 'Please choose at least one JPG, PNG, WebP, or GIF image.' });
    }

    const urls = savedList.map((f) => `/uploads/public/${f.filename}`);

    if (kind === 'storefront') {
      db.prepare(`UPDATE seller_profiles SET storefront_image = ?, updated_at = datetime('now') WHERE id = ?`).run(
        urls[0],
        profile.id
      );
      db.prepare(
        `INSERT INTO seller_audit_logs (seller_profile_id, actor_user_id, action, previous_status, new_status, verified_badge_state, physical_inspection_conducted, notes)
         VALUES (?, ?, 'Storefront Picture Updated', ?, ?, ?, ?, 'Seller uploaded a new storefront profile picture.')`
      ).run(
        profile.id,
        sellerId,
        profile.application_status,
        profile.application_status,
        profile.verified_badge,
        profile.physical_inspection_conducted
      );
      recordActivityLog({
        actorUserId: sellerId,
        actorEmail: profile.email,
        actorRole: 'seller',
        eventType: 'seller_photo_updated',
        summary: `${profile.business_name} updated their storefront profile picture`,
      });
      const refreshed = getSellerProfileRow(sellerId);
      return res.json({
        message: 'Profile picture updated successfully.',
        storefrontImage: urls[0],
        profile: refreshed ? formatSellerProfile(refreshed) : null,
      });
    }

    const existing = JSON.parse(profile.business_photos_json || '[]') as string[];
    const merged = [...existing, ...urls].slice(-8);
    db.prepare(`UPDATE seller_profiles SET business_photos_json = ?, updated_at = datetime('now') WHERE id = ?`).run(
      JSON.stringify(merged),
      profile.id
    );
    recordActivityLog({
      actorUserId: sellerId,
      actorEmail: profile.email,
      actorRole: 'seller',
      eventType: 'seller_gallery_updated',
      summary: `${profile.business_name} added ${savedList.length} business gallery photo(s)`,
    });
    const refreshed = getSellerProfileRow(sellerId);
    return res.json({
      message: 'Business gallery photos uploaded.',
      businessPhotos: merged,
      profile: refreshed ? formatSellerProfile(refreshed) : null,
    });
  }
);

sellerRouter.delete('/profile/photos', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const profile = getSellerProfileRow(sellerId);
  if (!profile) return res.status(404).json({ error: 'Seller profile not found.' });

  const targetUrl = sanitizeText(req.body?.url, 300);
  if (!targetUrl) return res.status(400).json({ error: 'Photo URL is required.' });

  const existing = JSON.parse(profile.business_photos_json || '[]') as string[];
  const nextPhotos = existing.filter((u) => u !== targetUrl);
  db.prepare(`UPDATE seller_profiles SET business_photos_json = ?, updated_at = datetime('now') WHERE id = ?`).run(
    JSON.stringify(nextPhotos),
    profile.id
  );
  const refreshed = getSellerProfileRow(sellerId);
  return res.json({
    message: 'Business photo removed.',
    businessPhotos: nextPhotos,
    profile: refreshed ? formatSellerProfile(refreshed) : null,
  });
});

sellerRouter.put('/profile', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const profile = getSellerProfileRow(sellerId);
  if (!profile) return res.status(404).json({ error: 'Seller profile not found.' });

  const legalName =
    req.body?.legalName !== undefined ? sanitizeText(req.body.legalName, 120) : profile.legal_name;
  const businessName =
    req.body?.businessName !== undefined ? sanitizeText(req.body.businessName, 140) : profile.business_name;
  const description =
    req.body?.description !== undefined ? sanitizeText(req.body.description, 1200) : profile.description;
  const phone =
    req.body?.phone !== undefined ? sanitizeText(req.body.phone, 40) : profile.phone;
  const physicalAddress =
    req.body?.physicalAddress !== undefined
      ? sanitizeText(req.body.physicalAddress, 250)
      : profile.physical_address;
  const locationCity =
    req.body?.locationCity !== undefined ? sanitizeText(req.body.locationCity, 100) : profile.location_city;
  const deliveryPickupNotes =
    req.body?.deliveryPickupNotes !== undefined
      ? sanitizeText(req.body.deliveryPickupNotes, 500)
      : profile.delivery_pickup_notes;
  const categories = Array.isArray(req.body?.categories)
    ? req.body.categories.map((c: unknown) => sanitizeText(c, 60)).filter(Boolean)
    : JSON.parse(profile.categories_json || '[]');

  if (!businessName) {
    return res.status(400).json({ error: 'Business Name cannot be empty.' });
  }
  if (!phone) {
    return res.status(400).json({ error: 'Contact telephone number cannot be empty.' });
  }

  db.transaction(() => {
    db.prepare(
      `UPDATE seller_profiles
       SET legal_name = ?, business_name = ?, description = ?, phone = ?, physical_address = ?,
           location_city = ?, delivery_pickup_notes = ?, categories_json = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      legalName || profile.legal_name,
      businessName,
      description,
      phone,
      physicalAddress,
      locationCity,
      deliveryPickupNotes,
      JSON.stringify(categories),
      profile.id
    );

    db.prepare(`UPDATE users SET full_name = ?, phone = ? WHERE id = ?`).run(
      legalName || profile.legal_name,
      phone || null,
      sellerId
    );

    db.prepare(
      `INSERT INTO seller_audit_logs (seller_profile_id, actor_user_id, action, previous_status, new_status, verified_badge_state, physical_inspection_conducted, notes)
       VALUES (?, ?, 'Profile Updated', ?, ?, ?, ?, ?)`
    ).run(
      profile.id,
      sellerId,
      profile.application_status,
      profile.application_status,
      profile.verified_badge,
      profile.physical_inspection_conducted,
      `Updated business profile (${businessName}, ${locationCity || 'no city set'}).`
    );
  })();

  recordActivityLog({
    actorUserId: sellerId,
    actorEmail: profile.email,
    actorRole: 'seller',
    eventType: 'seller_profile_updated',
    summary: `${businessName} updated their storefront & business profile`,
    details: locationCity || physicalAddress || '',
  });

  const refreshed = getSellerProfileRow(sellerId);
  return res.json({
    message: 'Business profile updated successfully.',
    profile: refreshed ? formatSellerProfile(refreshed) : null,
  });
});

sellerRouter.put('/payment-settings', async (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const profile = getSellerProfileRow(sellerId);
  if (!profile) return res.status(404).json({ error: 'Seller profile not found.' });

  const momoEnabled = req.body?.momoEnabled ? 1 : 0;
  const momoProvider = sanitizeText(req.body?.momoProvider, 80);
  const momoAccountName = sanitizeText(req.body?.momoAccountName, 120);
  const momoNumber = sanitizeText(req.body?.momoNumber, 40);
  const momoInstructions = sanitizeText(req.body?.momoInstructions, 500);

  const bankEnabled = req.body?.bankEnabled ? 1 : 0;
  const bankName = sanitizeText(req.body?.bankName, 120);
  const bankAccountName = sanitizeText(req.body?.bankAccountName, 120);
  const bankAccountNumber = sanitizeText(req.body?.bankAccountNumber, 60);
  const bankBranch = sanitizeText(req.body?.bankBranch, 120);
  const bankInstructions = sanitizeText(req.body?.bankInstructions, 500);

  const paystackSettlementBankCode = sanitizeText(req.body?.paystackSettlementBankCode, 40);
  const paystackSettlementAccountNumber = sanitizeText(req.body?.paystackSettlementAccountNumber, 30);
  const paystackSettlementType = sanitizeText(req.body?.paystackSettlementType, 30);
  let paystackAccountName = sanitizeText(req.body?.paystackAccountName, 140);

  if (momoEnabled && (!momoProvider || !momoAccountName || !momoNumber)) {
    return res.status(400).json({ error: 'Please complete all Mobile Money provider, account name, and number fields.' });
  }
  if (bankEnabled && (!bankName || !bankAccountName || !bankAccountNumber)) {
    return res.status(400).json({ error: 'Please complete all Bank Name, Account Holder Name, and Account Number fields.' });
  }

  db.prepare(
    `UPDATE seller_profiles
     SET momo_enabled = ?, momo_provider = ?, momo_account_name = ?, momo_number = ?, momo_instructions = ?,
         bank_enabled = ?, bank_name = ?, bank_account_name = ?, bank_account_number = ?, bank_branch = ?, bank_instructions = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    momoEnabled,
    momoProvider,
    momoAccountName,
    momoNumber,
    momoInstructions,
    bankEnabled,
    bankName,
    bankAccountName,
    bankAccountNumber,
    bankBranch,
    bankInstructions,
    profile.id
  );

  // If seller also supplied Paystack settlement credentials, sync Paystack subaccount immediately
  if (paystackSettlementBankCode && paystackSettlementAccountNumber) {
    if (!profile.agreement_accepted) {
      return res.status(400).json({
        error: 'Please accept the AIDOOMART Seller Platform Agreement before linking your automated payout account.',
      });
    }
    if (!isPaystackConfigured()) {
      return res.status(503).json({
        error: 'Manual details saved, but automated payout linking is not configured on the server yet.',
      });
    }
    try {
      const resolved = await resolveBankAccount(paystackSettlementAccountNumber, paystackSettlementBankCode);
      paystackAccountName = resolved.accountName || paystackAccountName;

      const sub = await upsertSellerSubaccount({
        existingSubaccountCode: profile.paystack_subaccount_code,
        businessName: profile.business_name,
        settlementBankCode: paystackSettlementBankCode,
        accountNumber: paystackSettlementAccountNumber,
        primaryContactEmail: profile.email,
        primaryContactName: profile.legal_name,
        primaryContactPhone: profile.phone,
      });

      db.prepare(
        `UPDATE seller_profiles
         SET paystack_subaccount_code = ?,
             paystack_subaccount_id = ?,
             paystack_settlement_bank_code = ?,
             paystack_settlement_account_number = ?,
             paystack_account_name = ?,
             paystack_settlement_type = ?,
             paystack_verified = 1,
             paystack_last_synced_at = datetime('now'),
             paystack_error = NULL,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        sub.subaccountCode,
        sub.id || null,
        paystackSettlementBankCode,
        paystackSettlementAccountNumber,
        paystackAccountName,
        paystackSettlementType || 'mobile_money',
        profile.id
      );
    } catch (err: any) {
      const errMsg = err?.message || 'Unable to sync automated payout account.';
      db.prepare(`UPDATE seller_profiles SET paystack_error = ?, updated_at = datetime('now') WHERE id = ?`).run(
        errMsg.slice(0, 400),
        profile.id
      );
      return res.status(400).json({ error: errMsg });
    }
  }

  recordActivityLog({
    actorUserId: sellerId,
    actorEmail: profile.email,
    actorRole: 'seller',
    eventType: 'seller_payment_settings_updated',
    summary: `${profile.business_name} updated payment receiving & settlement settings`,
    details: [
      paystackSettlementBankCode ? `Settlement BankCode: ${paystackSettlementBankCode}` : '',
      momoEnabled ? `MoMo: ${momoProvider}` : '',
      bankEnabled ? `Bank: ${bankName}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
  });

  const refreshed = getSellerProfileRow(sellerId);
  return res.json({
    message: paystackSettlementBankCode
      ? `Automated payout account synced (${PLATFORM_FEE_PERCENT}% commission split) and payout settings saved.`
      : 'Payment receiving details saved successfully.',
    profile: refreshed ? formatSellerProfile(refreshed) : null,
  });
});

sellerRouter.post('/subaccount/sync', async (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const profile = getSellerProfileRow(sellerId);
  if (!profile) return res.status(404).json({ error: 'Seller profile not found.' });

  if (!profile.agreement_accepted) {
    return res.status(400).json({
      error: 'Please accept the AIDOOMART Seller Platform Agreement before linking an automated payout account.',
    });
  }
  if (!isPaystackConfigured()) {
    return res.status(503).json({
      error: 'Online payout verification is not configured on the server yet.',
    });
  }

  const bankCode = sanitizeText(req.body?.settlementBankCode || req.body?.bankCode, 40);
  const accountNumber = sanitizeText(req.body?.accountNumber, 30);
  const settlementType = sanitizeText(req.body?.settlementType, 30) || 'mobile_money';

  if (!bankCode || !accountNumber) {
    return res.status(400).json({ error: 'Select your Ghana Mobile Money / bank provider and enter your account number.' });
  }

  try {
    const resolved = await resolveBankAccount(accountNumber, bankCode);
    const sub = await upsertSellerSubaccount({
      existingSubaccountCode: profile.paystack_subaccount_code,
      businessName: profile.business_name,
      settlementBankCode: bankCode,
      accountNumber,
      primaryContactEmail: profile.email,
      primaryContactName: profile.legal_name,
      primaryContactPhone: profile.phone,
    });

    db.transaction(() => {
      db.prepare(
        `UPDATE seller_profiles
         SET paystack_subaccount_code = ?,
             paystack_subaccount_id = ?,
             paystack_settlement_bank_code = ?,
             paystack_settlement_account_number = ?,
             paystack_account_name = ?,
             paystack_settlement_type = ?,
             paystack_verified = 1,
             paystack_last_synced_at = datetime('now'),
             paystack_error = NULL,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        sub.subaccountCode,
        sub.id || null,
        bankCode,
        accountNumber,
        resolved.accountName,
        settlementType,
        profile.id
      );

      db.prepare(
        `INSERT INTO seller_audit_logs (
          seller_profile_id, actor_user_id, action, previous_status, new_status,
          verified_badge_state, physical_inspection_conducted, notes
        ) VALUES (?, ?, 'Payout Account Synced', ?, ?, ?, ?, ?)`
      ).run(
        profile.id,
        sellerId,
        profile.application_status,
        profile.application_status,
        profile.verified_badge,
        profile.physical_inspection_conducted,
        `Linked Payout Account ${sub.subaccountCode} (${resolved.accountName}) at ${PLATFORM_FEE_PERCENT}% AIDOOMART commission split.`
      );

      recordActivityLog({
        actorUserId: sellerId,
        actorEmail: profile.email,
        actorRole: 'seller',
        eventType: 'payout_account_synced',
        summary: `${profile.business_name} linked payout account ${sub.subaccountCode}`,
        details: `Account: ${resolved.accountName} (${PLATFORM_FEE_PERCENT}% platform fee)`,
      });
    })();

    const refreshed = getSellerProfileRow(sellerId);
    return res.json({
      message: `Automated payout account ${sub.subaccountCode} verified and linked!`,
      subaccountCode: sub.subaccountCode,
      accountName: resolved.accountName,
      profile: refreshed ? formatSellerProfile(refreshed) : null,
    });
  } catch (err: any) {
    const errMsg = err?.message || 'Unable to verify and link automated payout account.';
    db.prepare(`UPDATE seller_profiles SET paystack_error = ?, updated_at = datetime('now') WHERE id = ?`).run(
      errMsg.slice(0, 400),
      profile.id
    );
    return res.status(400).json({ error: errMsg });
  }
});

sellerRouter.get('/products', (req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT p.*, c.name AS category_name, c.slug AS category_slug
       FROM products p
       JOIN categories c ON c.id = p.category_id
       WHERE p.seller_id = ?
       ORDER BY p.created_at DESC`
    )
    .all(req.authUser!.id) as Record<string, any>[];

  return res.json({
    products: rows.map((r) => ({
      id: r.id,
      sellerId: r.seller_id,
      categoryId: r.category_id,
      categoryName: r.category_name,
      categorySlug: r.category_slug,
      title: r.title,
      description: r.description,
      price: Number(r.price),
      stock: Number(r.stock),
      sizes: JSON.parse(r.sizes_json || '[]'),
      colors: JSON.parse(r.colors_json || '[]'),
      variations: JSON.parse(r.variations_json || '[]'),
      images: JSON.parse(r.images_json || '[]'),
      published: Boolean(r.published),
      moderatedReason: r.moderated_reason,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  });
});

sellerRouter.post(
  '/products/upload-images',
  maybeMultipart(publicImageUpload.array('images', 5)),
  (req: Request, res: Response) => {
    const profile = getSellerProfileRow(req.authUser!.id);
    if (!profile || profile.application_status !== 'Approved') {
      return res.status(403).json({ error: 'Only approved sellers can upload product images.' });
    }
    const multipartFiles = (req.files as Express.Multer.File[]) || [];
    const savedList =
      multipartFiles.length > 0
        ? multipartFiles.map((f) => ({ filename: f.filename }))
        : saveBase64Files(req.body?.files, {
            kind: 'image',
            destDir: PUBLIC_UPLOAD_DIR,
            maxFiles: 5,
            maxFileBytes: 10 * 1024 * 1024,
          });

    if (savedList.length === 0) {
      return res.status(400).json({ error: 'Please select valid JPG, PNG, or WebP product images.' });
    }
    return res.status(201).json({ images: savedList.map((f) => `/uploads/public/${f.filename}`) });
  }
);

sellerRouter.post('/products', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  if (req.authUser!.accountStatus !== 'Active') {
    return res.status(403).json({ error: 'Your seller account is currently restricted from adding products.' });
  }
  const profile = getSellerProfileRow(sellerId);
  if (!profile || profile.application_status !== 'Approved') {
    return res.status(403).json({
      error: 'Your seller application must be approved by an administrator before publishing products.',
    });
  }
  if (!profile.agreement_accepted) {
    return res.status(403).json({
      error: 'Please accept the AIDOOMART Seller Platform Agreement before listing products.',
    });
  }

  const title = sanitizeText(req.body?.title, 160);
  const description = sanitizeText(req.body?.description, 2000);
  const categoryId = parsePositiveIntId(req.body?.categoryId);
  const price = Number(req.body?.price);
  const stock = Math.floor(Number(req.body?.stock));
  const published = req.body?.published === false ? 0 : 1;
  const sizes = Array.isArray(req.body?.sizes)
    ? req.body.sizes.map((v: unknown) => sanitizeText(v, 40)).filter(Boolean)
    : [];
  const colors = Array.isArray(req.body?.colors)
    ? req.body.colors.map((v: unknown) => sanitizeText(v, 40)).filter(Boolean)
    : [];
  const variations = Array.isArray(req.body?.variations)
    ? req.body.variations.map((v: unknown) => sanitizeText(v, 60)).filter(Boolean)
    : [];
  const images = Array.isArray(req.body?.images)
    ? req.body.images
        .map((img: unknown) => sanitizeText(img, 300))
        .filter((img: string) => isSafePublicUploadPath(img))
    : [];

  if (!title || !description) {
    return res.status(400).json({ error: 'Product name and description are required.' });
  }
  if (!Number.isFinite(categoryId)) {
    return res.status(400).json({ error: 'Please select a valid category.' });
  }
  if (!Number.isFinite(price) || price <= 0) {
    return res.status(400).json({ error: 'Please enter a valid selling price greater than 0.' });
  }
  if (!Number.isFinite(stock) || stock < 0) {
    return res.status(400).json({ error: 'Stock quantity cannot be negative.' });
  }

  const cat = db.prepare(`SELECT id FROM categories WHERE id = ? AND active = 1`).get(categoryId);
  if (!cat) {
    return res.status(400).json({ error: 'Selected category does not exist.' });
  }

  const result = db
    .prepare(
      `INSERT INTO products (seller_id, category_id, title, description, price, stock, sizes_json, colors_json, variations_json, images_json, published)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      sellerId,
      categoryId,
      title,
      description,
      Number(price.toFixed(2)),
      stock,
      JSON.stringify(sizes),
      JSON.stringify(colors),
      JSON.stringify(variations),
      JSON.stringify(images),
      published
    );

  return res.status(201).json({ message: 'Product saved.', id: Number(result.lastInsertRowid) });
});

sellerRouter.put('/products/:id', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  if (req.authUser!.accountStatus !== 'Active') {
    return res.status(403).json({ error: 'Your seller account is currently restricted from updating products.' });
  }
  const profile = getSellerProfileRow(sellerId);
  if (!profile || profile.application_status !== 'Approved') {
    return res.status(403).json({ error: 'Only approved sellers can update products.' });
  }

  const productId = parsePositiveIntId(req.params.id);
  if (!productId) {
    return res.status(400).json({ error: 'Invalid product ID.' });
  }
  const existing = db.prepare(`SELECT * FROM products WHERE id = ? AND seller_id = ?`).get(productId, sellerId) as
    | Record<string, any>
    | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Product not found.' });
  }

  const title = sanitizeText(req.body?.title, 160) || existing.title;
  const description = sanitizeText(req.body?.description, 2000) || existing.description;
  const categoryId =
    req.body?.categoryId !== undefined ? parsePositiveIntId(req.body.categoryId) : Number(existing.category_id);
  const price = req.body?.price !== undefined ? Number(req.body.price) : Number(existing.price);
  const stock = req.body?.stock !== undefined ? Math.floor(Number(req.body.stock)) : Number(existing.stock);
  const published =
    typeof req.body?.published === 'boolean' ? (req.body.published ? 1 : 0) : existing.published;
  if (published === 1 && !profile.agreement_accepted) {
    return res.status(403).json({
      error: 'Please accept the AIDOOMART Seller Platform Agreement before publishing products.',
    });
  }
  const sizes = Array.isArray(req.body?.sizes)
    ? req.body.sizes.map((v: unknown) => sanitizeText(v, 40)).filter(Boolean)
    : JSON.parse(existing.sizes_json || '[]');
  const colors = Array.isArray(req.body?.colors)
    ? req.body.colors.map((v: unknown) => sanitizeText(v, 40)).filter(Boolean)
    : JSON.parse(existing.colors_json || '[]');
  const variations = Array.isArray(req.body?.variations)
    ? req.body.variations.map((v: unknown) => sanitizeText(v, 60)).filter(Boolean)
    : JSON.parse(existing.variations_json || '[]');
  const images = Array.isArray(req.body?.images)
    ? req.body.images
        .map((img: unknown) => sanitizeText(img, 300))
        .filter((img: string) => isSafePublicUploadPath(img))
    : JSON.parse(existing.images_json || '[]');

  if (!categoryId) {
    return res.status(400).json({ error: 'Please select a valid category.' });
  }
  const cat = db.prepare(`SELECT id FROM categories WHERE id = ? AND active = 1`).get(categoryId);
  if (!cat) {
    return res.status(400).json({ error: 'Selected category does not exist or is inactive.' });
  }

  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(stock) || stock < 0) {
    return res.status(400).json({ error: 'Invalid price or stock value.' });
  }

  db.prepare(
    `UPDATE products
     SET category_id = ?, title = ?, description = ?, price = ?, stock = ?,
         sizes_json = ?, colors_json = ?, variations_json = ?, images_json = ?, published = ?, updated_at = datetime('now')
     WHERE id = ? AND seller_id = ?`
  ).run(
    categoryId,
    title,
    description,
    Number(price.toFixed(2)),
    stock,
    JSON.stringify(sizes),
    JSON.stringify(colors),
    JSON.stringify(variations),
    JSON.stringify(images),
    published,
    productId,
    sellerId
  );

  return res.json({ message: 'Product updated.' });
});

sellerRouter.delete('/products/:id', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const productId = parsePositiveIntId(req.params.id);
  if (!productId) {
    return res.status(400).json({ error: 'Invalid product ID.' });
  }
  const hasOrders = db.prepare(`SELECT id FROM order_items WHERE product_id = ? LIMIT 1`).get(productId);
  if (hasOrders) {
    // Preserve order history integrity by unpublishing instead of breaking foreign keys
    const upd = db
      .prepare(`UPDATE products SET published = 0, updated_at = datetime('now') WHERE id = ? AND seller_id = ?`)
      .run(productId, sellerId);
    if (upd.changes === 0) return res.status(404).json({ error: 'Product not found.' });
    return res.json({ message: 'Product has existing order history, so it was unpublished instead of permanently deleted.' });
  }

  const del = db.prepare(`DELETE FROM products WHERE id = ? AND seller_id = ?`).run(productId, sellerId);
  if (del.changes === 0) return res.status(404).json({ error: 'Product not found.' });
  return res.json({ message: 'Product deleted.' });
});

sellerRouter.get('/orders', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const rows = db
    .prepare(
      `SELECT o.*, sp.business_name AS seller_business_name, sp.verified_badge AS seller_verified_badge
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       WHERE o.seller_id = ?
       ORDER BY o.created_at DESC`
    )
    .all(sellerId) as Record<string, any>[];

  const orders = rows.map((r) => {
    const items = db
      .prepare(
        `SELECT id, order_id AS orderId, product_id AS productId, product_title AS productTitle,
                product_image AS productImage, selected_variation AS selectedVariation,
                quantity, unit_price AS unitPrice, line_total AS lineTotal,
                promo_code_used AS promoCodeUsed, discount_percent AS discountPercent,
                discount_amount AS discountAmount,
                CASE WHEN final_line_total > 0 THEN final_line_total ELSE line_total END AS finalLineTotal
         FROM order_items WHERE order_id = ?`
      )
      .all(r.id);

    const payment = db
      .prepare(
        `SELECT p.*, u.full_name AS verified_by_name
         FROM payments p LEFT JOIN users u ON u.id = p.verified_by_id
         WHERE p.order_id = ?`
      )
      .get(r.id) as Record<string, any> | undefined;

    const history = payment
      ? db
          .prepare(
            `SELECT ph.id, ph.action, ph.status, u.full_name AS actorName, u.role AS actorRole,
                    ph.notes, ph.created_at AS createdAt
             FROM payment_history ph
             JOIN users u ON u.id = ph.actor_user_id
             WHERE ph.payment_id = ?
             ORDER BY ph.created_at DESC, ph.id DESC`
          )
          .all(payment.id)
      : [];

    const trackingEvents = db
      .prepare(
        `SELECT ote.id, ote.stage, ote.location, ote.note, ote.courier_name AS courierName,
                ote.waybill_number AS waybillNumber, u.role AS actorRole, ote.created_at AS createdAt
         FROM order_tracking_events ote
         JOIN users u ON u.id = ote.actor_user_id
         WHERE ote.order_id = ?
         ORDER BY ote.created_at DESC, ote.id DESC`
      )
      .all(r.id);

    const refundRow = db
      .prepare(`SELECT * FROM refund_requests WHERE order_id = ?`)
      .get(r.id) as Record<string, any> | undefined;

    const refundEvents = refundRow
      ? db
          .prepare(
            `SELECT re.id, re.stage, re.actor_role AS actorRole, COALESCE(u.full_name, 'System') AS actorName,
                    re.note, re.created_at AS createdAt
             FROM refund_events re
             LEFT JOIN users u ON u.id = re.actor_user_id
             WHERE re.refund_request_id = ?
             ORDER BY re.created_at DESC, re.id DESC`
          )
          .all(refundRow.id)
      : [];

    return {
      id: r.id,
      orderReference: r.order_reference,
      checkoutBatchRef: r.checkout_batch_ref,
      buyerId: r.buyer_id,
      buyerName: r.buyer_name,
      buyerEmail: r.buyer_email,
      buyerPhone: r.buyer_phone,
      sellerId: r.seller_id,
      sellerBusinessName: r.seller_business_name,
      sellerVerifiedBadge: Boolean(r.seller_verified_badge),
      fulfillmentMethod: r.fulfillment_method,
      deliveryAddress: r.delivery_address,
      deliveryNotes: r.delivery_notes,
      promoCodeUsed: r.promo_code_used,
      discountPercent: Number(r.discount_percent || 0),
      subtotalAmount: Number(r.subtotal_amount),
      discountAmount: Number(r.discount_amount),
      totalAmount: Number(r.total_amount),
      orderStatus: r.order_status,
      trackingStage: r.tracking_stage || 'Order Placed',
      trackingLocation: r.tracking_location || '',
      trackingNote: r.tracking_note || '',
      estimatedDelivery: r.estimated_delivery || '',
      courierContact: r.courier_contact || '',
      courierName: r.courier_name || '',
      waybillNumber: r.waybill_number || '',
      hasDeliveryPin: Boolean(r.delivery_pin),
      deliveryConfirmedBy: r.delivery_confirmed_by || '',
      deliveryConfirmedAt: r.delivery_confirmed_at || null,
      trackingEvents,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      items,
      payment: payment
        ? {
            id: payment.id,
            orderId: payment.order_id,
            orderReference: payment.order_reference,
            amountDue: Number(payment.amount_due),
            amountReported: payment.amount_reported !== null ? Number(payment.amount_reported) : null,
            amountConfirmed: payment.amount_confirmed !== null ? Number(payment.amount_confirmed) : null,
            paymentMethod: payment.payment_method,
            paymentGateway: payment.payment_gateway || 'manual',
            paystackReference: payment.paystack_reference || null,
            paystackChannel: payment.paystack_channel || null,
            paystackPaidAt: payment.paystack_paid_at || null,
            platformFeePercent: Number(payment.platform_fee_percent ?? PLATFORM_FEE_PERCENT),
            platformFeeAmount: Number(payment.platform_fee_amount ?? 0),
            sellerPayoutAmount: Number(payment.seller_payout_amount ?? 0),
            transactionReference: payment.transaction_reference,
            reportedPaidAt: payment.reported_paid_at,
            buyerNotes: payment.buyer_notes,
            status: payment.status,
            verifiedByName: payment.verified_by_name,
            verifiedAt: payment.verified_at,
            sellerNotes: payment.seller_notes,
            history,
          }
        : null,
      refundRequest: refundRow
        ? {
            id: refundRow.id,
            orderId: refundRow.order_id,
            orderReference: refundRow.order_reference,
            amountRequested: Number(refundRow.amount_requested),
            reasonCategory: refundRow.reason_category,
            reasonDetails: refundRow.reason_details,
            returnAccountDetails: refundRow.return_account_details || '',
            stage: refundRow.stage,
            sellerResponseNote: refundRow.seller_response_note || '',
            sellerRespondedAt: refundRow.seller_responded_at || null,
            adminDecisionNote: refundRow.admin_decision_note || '',
            adminDecidedAt: refundRow.admin_decided_at || null,
            paystackRefundId: refundRow.paystack_refund_id || null,
            paystackRefundStatus: refundRow.paystack_refund_status || null,
            refundedAt: refundRow.refunded_at || null,
            createdAt: refundRow.created_at,
            updatedAt: refundRow.updated_at,
            events: refundEvents,
          }
        : null,
    };
  });

  return res.json({ orders });
});

const ALLOWED_ORDER_STATUSES = new Set([
  'Pending Seller Confirmation',
  'Confirmed',
  'Processing',
  'Ready for Pickup / Dispatch',
  'Completed',
  'Cancelled',
]);

const ORDER_TRANSITIONS: Record<string, Set<string>> = {
  'Pending Seller Confirmation': new Set(['Pending Seller Confirmation', 'Confirmed', 'Processing', 'Cancelled']),
  Confirmed: new Set(['Confirmed', 'Processing', 'Ready for Pickup / Dispatch', 'Cancelled']),
  Processing: new Set(['Processing', 'Ready for Pickup / Dispatch', 'Cancelled']),
  'Ready for Pickup / Dispatch': new Set(['Ready for Pickup / Dispatch', 'Completed']),
  Completed: new Set(['Completed']),
  Cancelled: new Set(['Cancelled']),
};

sellerRouter.patch('/orders/:id/status', async (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const orderId = parsePositiveIntId(req.params.id);
  if (!orderId) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  const nextStatus = sanitizeText(req.body?.orderStatus, 60);
  const courierNameInput = sanitizeText(req.body?.courierName, 100);
  const waybillInput = sanitizeText(req.body?.waybillNumber, 100);
  const locationInput = sanitizeText(req.body?.trackingLocation, 140);
  const deliveryPinInput = sanitizeText(req.body?.deliveryPin, 20);

  if (!ALLOWED_ORDER_STATUSES.has(nextStatus)) {
    return res.status(400).json({ error: 'Invalid order status.' });
  }

  const order = db
    .prepare(
      `SELECT o.*, sp.business_name
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       WHERE o.id = ? AND o.seller_id = ?`
    )
    .get(orderId, sellerId) as Record<string, any> | undefined;

  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }

  const allowedNext = ORDER_TRANSITIONS[order.order_status];
  if (!allowedNext || !allowedNext.has(nextStatus)) {
    return res.status(400).json({
      error: `Invalid order workflow transition from "${order.order_status}" to "${nextStatus}". Follow Confirmed -> Processing -> Ready for Pickup / Dispatch -> Completed.`,
    });
  }

  const finalCourierName = courierNameInput || order.courier_name || '';
  const finalWaybill = waybillInput || order.waybill_number || '';
  const finalLocation = locationInput || order.tracking_location || '';

  if (nextStatus === 'Ready for Pickup / Dispatch' && (!finalCourierName || !finalWaybill || !finalLocation)) {
    return res.status(400).json({
      error:
        'To mark an order Dispatched / Ready for Pickup, provide the Courier / Rider Name, Waybill / Tracking Number, and current Checkpoint Location.',
    });
  }

  let deliveryConfirmedBy = order.delivery_confirmed_by || '';
  let deliveryConfirmedAt = order.delivery_confirmed_at || null;
  if (nextStatus === 'Completed' && order.order_status !== 'Completed') {
    if (order.delivery_confirmed_by !== 'buyer') {
      if (!order.delivery_pin) {
        return res.status(400).json({
          error:
            'No Delivery Confirmation PIN exists yet for this order. Dispatch the order first or ask the buyer to confirm delivery in their account.',
        });
      }
      if (!deliveryPinInput || !safeTimingEqual(deliveryPinInput, String(order.delivery_pin))) {
        return res.status(400).json({
          error:
            'Valid 6-digit Delivery Confirmation PIN from the buyer is required to mark this order Completed (or ask the buyer to click Confirm Delivery Received).',
        });
      }
      deliveryConfirmedBy = 'seller_pin';
      deliveryConfirmedAt = new Date().toISOString();
    }
  }

  const shouldEnsurePin = ['Confirmed', 'Processing', 'Ready for Pickup / Dispatch'].includes(nextStatus);
  const deliveryPin = order.delivery_pin || (shouldEnsurePin ? generateDeliveryPin() : '');

  const statusToStage: Record<string, string> = {
    'Pending Seller Confirmation': 'Order Placed',
    Confirmed: 'Confirmed & Preparing',
    Processing: 'Packed & Preparing Dispatch',
    'Ready for Pickup / Dispatch': 'Dispatched / Ready for Pickup',
    Completed: 'Delivered / Completed',
    Cancelled: 'Cancelled',
  };
  const derivedStage = statusToStage[nextStatus] || nextStatus;

  db.transaction(() => {
    if (nextStatus === 'Cancelled' && order.order_status !== 'Cancelled') {
      const orderItems = db
        .prepare(`SELECT product_id, quantity FROM order_items WHERE order_id = ?`)
        .all(orderId) as Array<{ product_id: number; quantity: number }>;
      const restoreStock = db.prepare(`UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?`);
      for (const oi of orderItems) {
        restoreStock.run(oi.quantity, oi.product_id);
      }
    }

    db.prepare(
      `UPDATE orders
       SET order_status = ?, tracking_stage = ?, tracking_location = ?,
           courier_name = ?, waybill_number = ?, delivery_pin = ?,
           delivery_confirmed_by = ?, delivery_confirmed_at = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nextStatus,
      derivedStage,
      finalLocation,
      finalCourierName,
      finalWaybill,
      deliveryPin,
      deliveryConfirmedBy,
      deliveryConfirmedAt,
      orderId
    );

    db.prepare(
      `INSERT INTO order_tracking_events (order_id, stage, location, note, courier_name, waybill_number, actor_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      derivedStage,
      finalLocation,
      nextStatus === 'Completed'
        ? `Order marked Completed (verified via ${deliveryConfirmedBy === 'buyer' ? 'Buyer Confirmation' : 'Buyer Delivery PIN'}).`
        : `Seller updated order workflow to "${nextStatus}".`,
      finalCourierName,
      finalWaybill,
      sellerId
    );
  })();

  createNotification({
    userId: order.buyer_id,
    title: `Order ${order.order_reference} Updated`,
    message: `${order.business_name} updated your order status to: ${nextStatus}.${
      finalWaybill ? ` Waybill: ${finalWaybill}` : ''
    }`,
    link: `/buyer-dashboard/orders/${orderId}`,
    type: 'order_update',
  });

  const baseUrl = getAppBaseUrl(req);
  await sendTransactionalEmail({
    toEmail: order.buyer_email,
    toName: order.buyer_name,
    subject: `Order ${order.order_reference} — ${nextStatus}`,
    eventType: 'buyer_order_status_update',
    headline: `Order Update: ${order.order_reference}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(order.buyer_name)},</p>
      <p>Seller <strong>${escapeHtml(order.business_name)}</strong> has updated order <strong>${escapeHtml(order.order_reference)}</strong> to:</p>
      <p style="font-size:16px;font-weight:700;color:#0B1F3A;">${escapeHtml(nextStatus)}</p>
      ${finalCourierName ? `<p><strong>Courier:</strong> ${escapeHtml(finalCourierName)}${finalWaybill ? ` · <strong>Waybill:</strong> ${escapeHtml(finalWaybill)}` : ''}</p>` : ''}
    `,
    ctaLabel: 'Track Your Order',
    ctaUrl: `${baseUrl}/track-order?code=${encodeURIComponent(order.order_reference)}`,
  });

  return res.json({ message: `Order status updated to ${nextStatus}.`, orderStatus: nextStatus });
});

sellerRouter.post('/orders/:id/tracking', async (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const orderId = parsePositiveIntId(req.params.id);
  if (!orderId) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  const trackingStage = sanitizeText(req.body?.trackingStage, 80);
  const trackingLocation = sanitizeText(req.body?.trackingLocation, 140);
  const trackingNote = sanitizeText(req.body?.trackingNote, 400);
  const estimatedDelivery = sanitizeText(req.body?.estimatedDelivery, 100);
  const courierContact = sanitizeText(req.body?.courierContact, 100);
  const courierNameInput = sanitizeText(req.body?.courierName, 100);
  const waybillInput = sanitizeText(req.body?.waybillNumber, 100);
  const deliveryPinInput = sanitizeText(req.body?.deliveryPin, 20);
  const requestedStatus = sanitizeText(req.body?.orderStatus, 60);

  if (!trackingStage) {
    return res.status(400).json({ error: 'Please select or enter a tracking stage.' });
  }

  const order = db
    .prepare(
      `SELECT o.*, sp.business_name
       FROM orders o
       JOIN seller_profiles sp ON sp.user_id = o.seller_id
       WHERE o.id = ? AND o.seller_id = ?`
    )
    .get(orderId, sellerId) as Record<string, any> | undefined;

  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }

  if (order.order_status === 'Cancelled' && requestedStatus && requestedStatus !== 'Cancelled') {
    return res.status(400).json({ error: 'Cancelled orders cannot change workflow status.' });
  }
  if (requestedStatus === 'Cancelled' && order.order_status !== 'Cancelled') {
    return res.status(400).json({ error: 'Use order status update to cancel an order so stock is restored.' });
  }

  const nextOrderStatus = ALLOWED_ORDER_STATUSES.has(requestedStatus)
    ? requestedStatus
    : order.order_status;

  const allowedNext = ORDER_TRANSITIONS[order.order_status];
  if (requestedStatus && (!allowedNext || !allowedNext.has(nextOrderStatus))) {
    return res.status(400).json({
      error: `Invalid order workflow transition from "${order.order_status}" to "${nextOrderStatus}".`,
    });
  }

  const finalCourierName = courierNameInput || order.courier_name || '';
  const finalWaybill = waybillInput || order.waybill_number || '';
  const stageNeedsDispatchInfo =
    nextOrderStatus === 'Ready for Pickup / Dispatch' ||
    ['In Transit', 'Out for Delivery', 'Dispatched / Ready for Pickup', 'Ready for Pickup'].includes(trackingStage);

  if (stageNeedsDispatchInfo && (!finalCourierName || !finalWaybill || !trackingLocation)) {
    return res.status(400).json({
      error:
        'Dispatch & transit updates require Courier / Provider Name, Waybill / Tracking Number, and current Checkpoint Location.',
    });
  }

  let deliveryConfirmedBy = order.delivery_confirmed_by || '';
  let deliveryConfirmedAt = order.delivery_confirmed_at || null;
  if (
    (nextOrderStatus === 'Completed' || trackingStage === 'Delivered / Completed') &&
    order.order_status !== 'Completed'
  ) {
    if (order.delivery_confirmed_by !== 'buyer') {
      if (!order.delivery_pin) {
        return res.status(400).json({
          error: 'No Delivery Confirmation PIN exists yet. Dispatch the order before completing.',
        });
      }
      if (!deliveryPinInput || !safeTimingEqual(deliveryPinInput, String(order.delivery_pin))) {
        return res.status(400).json({
          error:
            'Enter the buyer’s 6-digit Delivery Confirmation PIN to complete this order (or have the buyer confirm delivery).',
        });
      }
      deliveryConfirmedBy = 'seller_pin';
      deliveryConfirmedAt = new Date().toISOString();
    }
  }

  const deliveryPin = order.delivery_pin || generateDeliveryPin();

  db.transaction(() => {
    db.prepare(
      `UPDATE orders
       SET order_status = ?, tracking_stage = ?, tracking_location = ?, tracking_note = ?,
           estimated_delivery = ?, courier_contact = ?, courier_name = ?, waybill_number = ?,
           delivery_pin = ?, delivery_confirmed_by = ?, delivery_confirmed_at = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nextOrderStatus,
      trackingStage,
      trackingLocation,
      trackingNote,
      estimatedDelivery,
      courierContact,
      finalCourierName,
      finalWaybill,
      deliveryPin,
      deliveryConfirmedBy,
      deliveryConfirmedAt,
      orderId
    );

    db.prepare(
      `INSERT INTO order_tracking_events (order_id, stage, location, note, courier_name, waybill_number, actor_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      trackingStage,
      trackingLocation,
      trackingNote || `Order milestone updated to ${trackingStage}.`,
      finalCourierName,
      finalWaybill,
      sellerId
    );
  })();

  createNotification({
    userId: order.buyer_id,
    title: `Tracking Update: ${order.order_reference}`,
    message: `${order.business_name}: ${trackingStage}${trackingLocation ? ` (${trackingLocation})` : ''}${
      finalWaybill ? ` · Waybill ${finalWaybill}` : ''
    }`,
    link: `/track-order?code=${order.order_reference}`,
    type: 'tracking_update',
  });

  const baseUrl = getAppBaseUrl(req);
  await sendTransactionalEmail({
    toEmail: order.buyer_email,
    toName: order.buyer_name,
    subject: `Tracking Update for Order ${order.order_reference}: ${trackingStage}`,
    eventType: 'buyer_tracking_update',
    headline: `Order Tracking Update: ${order.order_reference}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(order.buyer_name)},</p>
      <p><strong>${escapeHtml(order.business_name)}</strong> posted a tracking update for your order <strong>${escapeHtml(order.order_reference)}</strong>:</p>
      <div style="margin:16px 0;padding:14px 16px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;">
        <p style="margin:0 0 6px 0;"><strong>Stage:</strong> ${escapeHtml(trackingStage)}</p>
        ${finalCourierName ? `<p style="margin:0 0 6px 0;"><strong>Courier:</strong> ${escapeHtml(finalCourierName)}</p>` : ''}
        ${finalWaybill ? `<p style="margin:0 0 6px 0;"><strong>Waybill / Tracking #:</strong> ${escapeHtml(finalWaybill)}</p>` : ''}
        ${trackingLocation ? `<p style="margin:0 0 6px 0;"><strong>Location:</strong> ${escapeHtml(trackingLocation)}</p>` : ''}
        ${estimatedDelivery ? `<p style="margin:0 0 6px 0;"><strong>Estimated Arrival:</strong> ${escapeHtml(estimatedDelivery)}</p>` : ''}
        ${courierContact ? `<p style="margin:0 0 6px 0;"><strong>Rider Contact:</strong> ${escapeHtml(courierContact)}</p>` : ''}
        ${trackingNote ? `<p style="margin:0;"><strong>Note:</strong> ${escapeHtml(trackingNote)}</p>` : ''}
      </div>
    `,
    ctaLabel: 'Track Order Progress',
    ctaUrl: `${baseUrl}/track-order?code=${encodeURIComponent(order.order_reference)}`,
  });

  return res.json({
    message: `Tracking updated to "${trackingStage}". Buyer has been notified.`,
  });
});

sellerRouter.post('/payments/:orderId/verify', async (req: Request, res: Response) => {
  const seller = req.authUser!;
  const orderId = parsePositiveIntId(req.params.orderId);
  if (!orderId) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  const decision = sanitizeText(req.body?.decision, 60);
  const hasAmountConfirmed = req.body?.amountConfirmed !== undefined && req.body?.amountConfirmed !== null && req.body?.amountConfirmed !== '';
  const amountConfirmedRaw = hasAmountConfirmed ? Number(req.body.amountConfirmed) : null;
  if (hasAmountConfirmed && (!Number.isFinite(amountConfirmedRaw) || (amountConfirmedRaw as number) <= 0 || (amountConfirmedRaw as number) > 10_000_000)) {
    return res.status(400).json({ error: 'Confirmed amount must be a valid positive number.' });
  }
  const sellerNotes = sanitizeText(req.body?.sellerNotes, 500);

  const decisionMap: Record<string, { status: string; action: string }> = {
    confirm: { status: 'Payment Confirmed', action: 'Seller Confirmed Payment Receipt' },
    not_received: { status: 'Payment Not Received', action: 'Seller Reported Payment Not Received' },
    amount_mismatch: { status: 'Payment Amount Mismatch', action: 'Seller Flagged Incorrect Amount' },
    under_review: { status: 'Payment Under Review', action: 'Seller Flagged Unmatched / Suspicious Report' },
    request_info: { status: 'Payment Under Review', action: 'Seller Requested Additional Payment Information' },
  };

  const mapped = decisionMap[decision];
  if (!mapped) {
    return res.status(400).json({
      error: 'Invalid payment verification decision. Refunds must go through the multi-stage Refund Review workflow.',
    });
  }

  const row = db
    .prepare(
      `SELECT p.*, o.buyer_email, o.buyer_name, o.order_status, sp.business_name
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       JOIN seller_profiles sp ON sp.user_id = p.seller_id
       WHERE p.order_id = ? AND p.seller_id = ?`
    )
    .get(orderId, seller.id) as Record<string, any> | undefined;

  if (!row) {
    return res.status(404).json({ error: 'Payment record not found.' });
  }
  if (row.payment_gateway === 'paystack' && row.status === 'Payment Confirmed') {
    return res.status(400).json({
      error: 'Online payments are verified automatically and cannot be overridden manually.',
    });
  }
  if (decision === 'confirm' && row.order_status === 'Cancelled') {
    return res.status(400).json({ error: 'Cannot confirm payment on a cancelled order.' });
  }

  const confirmedAmt =
    decision === 'confirm'
      ? Number((amountConfirmedRaw && amountConfirmedRaw > 0 ? amountConfirmedRaw : row.amount_due).toFixed(2))
      : row.amount_confirmed;

  const platformFeeAmount =
    decision === 'confirm' && confirmedAmt
      ? Number(((Number(confirmedAmt) * PLATFORM_FEE_PERCENT) / 100).toFixed(2))
      : Number(row.platform_fee_amount || 0);
  const sellerPayoutAmount =
    decision === 'confirm' && confirmedAmt
      ? Number((Number(confirmedAmt) - platformFeeAmount).toFixed(2))
      : Number(row.seller_payout_amount || 0);

  db.transaction(() => {
    db.prepare(
      `UPDATE payments
       SET status = ?, amount_confirmed = ?, platform_fee_percent = ?, platform_fee_amount = ?, seller_payout_amount = ?,
           verified_by_id = ?, verified_at = datetime('now'),
           seller_notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      mapped.status,
      confirmedAmt,
      PLATFORM_FEE_PERCENT,
      platformFeeAmount,
      sellerPayoutAmount,
      seller.id,
      sellerNotes || null,
      row.id
    );

    db.prepare(
      `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      row.id,
      mapped.action,
      mapped.status,
      seller.id,
      sellerNotes || `${mapped.action}${confirmedAmt ? ` (GHS ${Number(confirmedAmt).toFixed(2)})` : ''}`
    );

    createNotification({
      userId: row.buyer_id,
      title: `Payment Status: ${row.order_reference}`,
      message: `${row.business_name} updated payment status to: ${mapped.status}.`,
      link: `/buyer-dashboard/orders/${orderId}`,
      type: 'payment_update',
    });
  })();

  await sendTransactionalEmail({
    toEmail: row.buyer_email,
    toName: row.buyer_name,
    subject: `Payment Status Update for ${row.order_reference}`,
    eventType: 'buyer_payment_update',
    headline: `Payment Update: ${row.order_reference}`,
    bodyHtml: `
      <p>Hello ${escapeHtml(row.buyer_name)},</p>
      <p><strong>${escapeHtml(row.business_name)}</strong> updated the payment status for order <strong>${escapeHtml(row.order_reference)}</strong> to:</p>
      <p style="font-size:16px;font-weight:700;color:#0B1F3A;">${escapeHtml(mapped.status)}</p>
      ${sellerNotes ? `<p><strong>Seller Note:</strong> ${escapeHtml(sellerNotes)}</p>` : ''}
    `,
  });

  return res.json({ message: `Payment updated to ${mapped.status}.`, status: mapped.status });
});

sellerRouter.get('/refunds', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const rows = db
    .prepare(
      `SELECT rr.*, u_b.full_name AS buyer_name, u_b.email AS buyer_email, u_b.phone AS buyer_phone,
              p.payment_gateway, p.paystack_reference, p.status AS payment_status
       FROM refund_requests rr
       JOIN users u_b ON u_b.id = rr.buyer_id
       JOIN payments p ON p.id = rr.payment_id
       WHERE rr.seller_id = ?
       ORDER BY rr.updated_at DESC`
    )
    .all(sellerId) as Record<string, any>[];

  const eventStmt = db.prepare(
    `SELECT re.id, re.stage, re.actor_role AS actorRole, COALESCE(u.full_name, 'System') AS actorName,
            re.note, re.created_at AS createdAt
     FROM refund_events re
     LEFT JOIN users u ON u.id = re.actor_user_id
     WHERE re.refund_request_id = ?
     ORDER BY re.created_at DESC, re.id DESC`
  );

  return res.json({
    refunds: rows.map((r) => ({
      id: r.id,
      orderId: r.order_id,
      orderReference: r.order_reference,
      buyerName: r.buyer_name,
      buyerEmail: r.buyer_email,
      buyerPhone: r.buyer_phone || '',
      amountRequested: Number(r.amount_requested),
      reasonCategory: r.reason_category,
      reasonDetails: r.reason_details,
      returnAccountDetails: r.return_account_details || '',
      stage: r.stage,
      paymentGateway: r.payment_gateway || 'manual',
      paystackReference: r.paystack_reference || null,
      sellerResponseNote: r.seller_response_note || '',
      sellerRespondedAt: r.seller_responded_at || null,
      adminDecisionNote: r.admin_decision_note || '',
      adminDecidedAt: r.admin_decided_at || null,
      paystackRefundId: r.paystack_refund_id || null,
      paystackRefundStatus: r.paystack_refund_status || null,
      refundedAt: r.refunded_at || null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      events: eventStmt.all(r.id),
    })),
  });
});

sellerRouter.post('/refunds/:refundId/respond', async (req: Request, res: Response) => {
  const seller = req.authUser!;
  const refundId = parsePositiveIntId(req.params.refundId);
  if (!refundId) {
    return res.status(400).json({ error: 'Invalid refund request ID.' });
  }

  const action = sanitizeText(req.body?.action, 30);
  const note = sanitizeText(req.body?.note, 600);
  const manualRefundReference = sanitizeText(req.body?.manualRefundReference, 100);

  if (!['approve', 'dispute', 'mark_review'].includes(action)) {
    return res.status(400).json({ error: 'Invalid refund action. Choose approve, dispute, or mark_review.' });
  }
  if (action === 'dispute' && note.length < 10) {
    return res.status(400).json({
      error: 'Please provide a clear explanation (at least 10 characters) when disputing a buyer refund request.',
    });
  }

  const row = db
    .prepare(
      `SELECT rr.*, p.payment_gateway, p.paystack_reference, p.status AS payment_status,
              u_b.email AS buyer_email, u_b.full_name AS buyer_name, sp.business_name
       FROM refund_requests rr
       JOIN payments p ON p.id = rr.payment_id
       JOIN users u_b ON u_b.id = rr.buyer_id
       JOIN seller_profiles sp ON sp.user_id = rr.seller_id
       WHERE rr.id = ? AND rr.seller_id = ?`
    )
    .get(refundId, seller.id) as Record<string, any> | undefined;

  if (!row) {
    return res.status(404).json({ error: 'Refund request not found.' });
  }

  if (!['Requested', 'Under Seller Review', 'Seller Approved'].includes(row.stage)) {
    return res.status(400).json({
      error: `This refund request is already at stage "${row.stage}" and cannot be modified by the seller.`,
    });
  }

  const baseUrl = getAppBaseUrl(req);

  if (action === 'mark_review') {
    if (row.stage !== 'Requested') {
      return res.status(400).json({ error: 'Refund request is already past Requested stage.' });
    }
    db.transaction(() => {
      db.prepare(
        `UPDATE refund_requests SET stage = 'Under Seller Review', seller_response_note = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(note || 'Seller is reviewing the refund evidence and order dispatch record.', refundId);
      db.prepare(
        `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
         VALUES (?, 'Under Seller Review', ?, 'seller', ?)`
      ).run(refundId, seller.id, note || 'Seller began reviewing the refund claim.');
      createNotification({
        userId: row.buyer_id,
        title: `Refund Under Seller Review: ${row.order_reference}`,
        message: `${row.business_name} is reviewing your refund request (${row.reason_category}).`,
        link: `/buyer-dashboard/orders/${row.order_id}`,
        type: 'refund_update',
      });
    })();
    return res.json({ message: 'Refund marked Under Seller Review.', stage: 'Under Seller Review' });
  }

  if (action === 'dispute') {
    db.transaction(() => {
      db.prepare(
        `UPDATE refund_requests
         SET stage = 'Disputed', seller_response_note = ?, seller_responded_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ?`
      ).run(note, refundId);
      db.prepare(
        `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
         VALUES (?, 'Disputed', ?, 'seller', ?)`
      ).run(refundId, seller.id, note);
      createNotification({
        userId: row.buyer_id,
        title: `Refund Disputed — Escalated to Admin: ${row.order_reference}`,
        message: `${row.business_name} disputed your refund request. An AIDOOMART Administrator will make the final ruling.`,
        link: `/buyer-dashboard/orders/${row.order_id}`,
        type: 'refund_disputed',
      });
      const admins = db.prepare(`SELECT id FROM users WHERE role = 'admin'`).all() as Array<{ id: number }>;
      for (const adm of admins) {
        createNotification({
          userId: adm.id,
          title: `Refund Dispute Requires Review: ${row.order_reference}`,
          message: `${row.business_name} disputed a GHS ${Number(row.amount_requested).toFixed(2)} refund (${row.reason_category}).`,
          link: `/admin?tab=refunds`,
          type: 'refund_disputed',
        });
      }
      recordActivityLog({
        actorUserId: seller.id,
        actorEmail: seller.email,
        actorRole: 'seller',
        eventType: 'refund_disputed',
        summary: `Seller disputed refund for ${row.order_reference} (GHS ${Number(row.amount_requested).toFixed(2)})`,
        details: note,
      });
    })();

    await sendAdminAlertEmail({
      subject: `AIDOOMART Refund Dispute: Order ${row.order_reference}`,
      eventType: 'admin_refund_dispute',
      headline: `Refund Dispute Escalated: ${row.order_reference}`,
      bodyHtml: `
        <p><strong>${escapeHtml(row.business_name)}</strong> has disputed a refund request from <strong>${escapeHtml(
          row.buyer_name
        )}</strong>.</p>
        <p><strong>Amount:</strong> GHS ${Number(row.amount_requested).toFixed(2)}<br/>
           <strong>Buyer Reason:</strong> ${escapeHtml(row.reason_category)} — ${escapeHtml(row.reason_details)}<br/>
           <strong>Seller Dispute Note:</strong> ${escapeHtml(note)}</p>
      `,
      ctaLabel: 'Review Dispute in Admin Dashboard',
      ctaUrl: `${baseUrl}/admin?tab=refunds`,
    }).catch(() => {});

    return res.json({
      message: 'Refund request disputed and escalated to Administrator review.',
      stage: 'Disputed',
    });
  }

  // action === 'approve'
  if (row.payment_gateway === 'paystack' && row.paystack_reference) {
    if (!isPaystackConfigured()) {
      return res.status(503).json({
        error: 'Online payment gateway is not configured on this server to execute automatic refunds.',
      });
    }
    try {
      const psRefund = await createRefund({
        transactionReference: row.paystack_reference,
        amountGhs: Number(row.amount_requested),
        customerNote: `Approved refund for ${row.order_reference}: ${row.reason_category}`,
        merchantNote: note || `Seller approved refund for ${row.order_reference}`,
      });

      const isImmediateProcessed = psRefund.status === 'processed';
      const nextStage = isImmediateProcessed ? 'Refunded' : 'Processing Paystack Refund';
      const nextPaymentStatus = isImmediateProcessed ? 'Refunded' : 'Refund Pending';

      db.transaction(() => {
        db.prepare(
          `UPDATE refund_requests
           SET stage = ?, seller_response_note = ?, seller_responded_at = datetime('now'),
               paystack_refund_id = ?, paystack_refund_status = ?,
               refunded_at = CASE WHEN ? = 'Refunded' THEN datetime('now') ELSE refunded_at END,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          nextStage,
          note || 'Approved by seller; online refund initiated.',
          String(psRefund.id || ''),
          psRefund.status,
          nextStage,
          refundId
        );

        db.prepare(
          `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
           VALUES (?, 'Seller Approved', ?, 'seller', ?)`
        ).run(refundId, seller.id, note || 'Seller approved the buyer refund request.');

        db.prepare(
          `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
           VALUES (?, ?, ?, 'system', ?)`
        ).run(
          refundId,
          nextStage,
          seller.id,
          `Online refund initiated (ID: ${psRefund.id || 'pending'}, Status: ${psRefund.status}).`
        );

        db.prepare(
          `UPDATE payments
           SET status = ?, paystack_refund_id = ?, verified_by_id = ?, verified_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ?`
        ).run(nextPaymentStatus, String(psRefund.id || ''), seller.id, row.payment_id);

        db.prepare(
          `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
           VALUES (?, 'Seller Approved Online Refund', ?, ?, ?)`
        ).run(
          row.payment_id,
          nextPaymentStatus,
          seller.id,
          `Online refund ${psRefund.status} (ID: ${psRefund.id || 'N/A'}).`
        );

        createNotification({
          userId: row.buyer_id,
          title: `Refund ${isImmediateProcessed ? 'Completed' : 'Approved'}: ${row.order_reference}`,
          message: `${row.business_name} approved your refund of GHS ${Number(row.amount_requested).toFixed(2)}. Status: ${psRefund.status}.`,
          link: `/buyer-dashboard/orders/${row.order_id}`,
          type: 'refund_update',
        });
      })();

      await sendTransactionalEmail({
        toEmail: row.buyer_email,
        toName: row.buyer_name,
        subject: `Refund Approved for Order ${row.order_reference}`,
        eventType: 'buyer_refund_approved',
        headline: `Refund Approved: ${row.order_reference}`,
        bodyHtml: `
          <p>Hello ${escapeHtml(row.buyer_name)},</p>
          <p>Your refund request for order <strong>${escapeHtml(row.order_reference)}</strong> (<strong>GHS ${Number(
            row.amount_requested
          ).toFixed(2)}</strong>) has been approved and submitted to your original payment method.</p>
          <p><strong>Status:</strong> ${escapeHtml(isImmediateProcessed ? 'Refunded' : 'Processing Online Refund')}</p>
          ${note ? `<p><strong>Seller Note:</strong> ${escapeHtml(note)}</p>` : ''}
        `,
        ctaLabel: 'View Order & Refund Status',
        ctaUrl: `${baseUrl}/buyer-dashboard/orders/${row.order_id}`,
      }).catch(() => {});

      return res.json({
        message: isImmediateProcessed
          ? 'Refund approved and processed automatically!'
          : 'Refund approved and queued for automated settlement.',
        stage: nextStage,
      });
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || 'Online refund initiation was rejected. Please contact Admin.',
      });
    }
  }

  // Manual payment refund approval flow (requires manual transfer reference to finalize to Refunded)
  const isFinalizingManual = Boolean(manualRefundReference && manualRefundReference.length >= 4);
  const nextStage = isFinalizingManual ? 'Refunded' : 'Seller Approved';
  const nextPayStatus = isFinalizingManual ? 'Refunded' : 'Refund Pending';

  db.transaction(() => {
    db.prepare(
      `UPDATE refund_requests
       SET stage = ?,
           seller_response_note = ?,
           seller_responded_at = COALESCE(seller_responded_at, datetime('now')),
           refunded_at = CASE WHEN ? = 'Refunded' THEN datetime('now') ELSE refunded_at END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nextStage,
      [note, manualRefundReference ? `Return Ref: ${manualRefundReference}` : ''].filter(Boolean).join(' | '),
      nextStage,
      refundId
    );

    db.prepare(
      `INSERT INTO refund_events (refund_request_id, stage, actor_user_id, actor_role, note)
       VALUES (?, ?, ?, 'seller', ?)`
    ).run(
      refundId,
      nextStage,
      seller.id,
      isFinalizingManual
        ? `Manual refund transferred (Ref: ${manualRefundReference}). ${note}`
        : note || 'Seller approved manual refund; transfer reference pending.'
    );

    db.prepare(
      `UPDATE payments SET status = ?, verified_by_id = ?, verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
    ).run(nextPayStatus, seller.id, row.payment_id);

    db.prepare(
      `INSERT INTO payment_history (payment_id, action, status, actor_user_id, notes)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      row.payment_id,
      isFinalizingManual ? 'Manual Refund Completed' : 'Seller Approved Refund',
      nextPayStatus,
      seller.id,
      manualRefundReference ? `Transfer Reference: ${manualRefundReference}` : note || 'Approved by seller.'
    );

    createNotification({
      userId: row.buyer_id,
      title: `Refund ${isFinalizingManual ? 'Completed' : 'Approved'}: ${row.order_reference}`,
      message: isFinalizingManual
        ? `${row.business_name} completed your manual refund (Ref: ${manualRefundReference}).`
        : `${row.business_name} approved your refund request and is preparing return transfer.`,
      link: `/buyer-dashboard/orders/${row.order_id}`,
      type: 'refund_update',
    });
  })();

  return res.json({
    message: isFinalizingManual
      ? 'Refund completed and reference recorded.'
      : 'Refund approved. Enter your return transfer reference to mark it Refunded.',
    stage: nextStage,
  });
});

// Homepage Marketing & Promotions for Approved Sellers
sellerRouter.get('/promotions', (req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT pr.*, p.title AS productTitle
       FROM seller_promotions pr
       LEFT JOIN products p ON p.id = pr.product_id
       WHERE pr.seller_id = ?
       ORDER BY pr.created_at DESC`
    )
    .all(req.authUser!.id);
  return res.json({ promotions: rows });
});

sellerRouter.post('/promotions', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  if (req.authUser!.accountStatus !== 'Active') {
    return res.status(403).json({ error: 'Your seller account is currently restricted.' });
  }
  const profile = getSellerProfileRow(sellerId);
  if (!profile || profile.application_status !== 'Approved') {
    return res.status(403).json({ error: 'Only approved sellers can create homepage promotions.' });
  }
  if (!profile.agreement_accepted) {
    return res.status(403).json({
      error: 'Please accept the AIDOOMART Seller Platform Agreement before submitting promotions.',
    });
  }

  const title = sanitizeText(req.body?.title, 120);
  const description = sanitizeText(req.body?.description, 400);
  const productId = req.body?.productId ? parsePositiveIntId(req.body.productId) : null;
  if (req.body?.productId && !productId) {
    return res.status(400).json({ error: 'Invalid featured product selection.' });
  }
  const submit = Boolean(req.body?.submitForReview);
  const startsAt = sanitizeText(req.body?.startsAt, 40) || null;
  const expiresAt = sanitizeText(req.body?.expiresAt, 40) || null;

  if (!title || !description) {
    return res.status(400).json({ error: 'Title and description are required.' });
  }

  let bannerImage: string | null = null;
  if (productId) {
    const prod = db
      .prepare(`SELECT id, images_json FROM products WHERE id = ? AND seller_id = ? AND published = 1`)
      .get(productId, sellerId) as { id: number; images_json: string } | undefined;
    if (!prod) {
      return res.status(400).json({ error: 'Selected featured product must belong to you and be published.' });
    }
    const imgs = JSON.parse(prod.images_json || '[]') as string[];
    bannerImage = imgs[0] || null;
  }

  const status = submit ? 'Pending Review' : 'Draft';
  db.prepare(
    `INSERT INTO seller_promotions (seller_id, product_id, title, description, banner_image, status, starts_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sellerId, productId, title, description, bannerImage, status, startsAt, expiresAt);

  return res.status(201).json({ message: submit ? 'Promotion submitted for admin approval.' : 'Promotion saved as Draft.' });
});

sellerRouter.patch('/promotions/:id', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  if (req.authUser!.accountStatus !== 'Active') {
    return res.status(403).json({ error: 'Your seller account is currently restricted.' });
  }
  const profile = getSellerProfileRow(sellerId);
  if (!profile || profile.application_status !== 'Approved') {
    return res.status(403).json({ error: 'Only approved sellers can manage homepage promotions.' });
  }
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid promotion ID.' });
  const promo = db.prepare(`SELECT * FROM seller_promotions WHERE id = ? AND seller_id = ?`).get(id, sellerId) as
    | Record<string, any>
    | undefined;
  if (!promo) return res.status(404).json({ error: 'Promotion not found.' });

  const action = sanitizeText(req.body?.action, 30);
  if (action === 'unpublish') {
    db.prepare(`UPDATE seller_promotions SET status = 'Unpublished', updated_at = datetime('now') WHERE id = ?`).run(id);
    return res.json({ message: 'Promotion unpublished.' });
  }
  if (action === 'submit') {
    db.prepare(`UPDATE seller_promotions SET status = 'Pending Review', updated_at = datetime('now') WHERE id = ?`).run(id);
    return res.json({ message: 'Promotion submitted for admin review.' });
  }

  const title = sanitizeText(req.body?.title, 120) || promo.title;
  const description = sanitizeText(req.body?.description, 400) || promo.description;
  db.prepare(`UPDATE seller_promotions SET title = ?, description = ?, updated_at = datetime('now') WHERE id = ?`).run(
    title,
    description,
    id
  );
  return res.json({ message: 'Promotion updated.' });
});

sellerRouter.get('/complaints', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const complaints = db
    .prepare(
      `SELECT c.id, c.order_id AS orderId, o.order_reference AS orderReference,
              c.reporter_id AS reporterId, u.full_name AS reporterName, u.role AS reporterRole,
              c.subject, c.message, c.status, c.seller_response AS sellerResponse,
              c.created_at AS createdAt, c.updated_at AS updatedAt
       FROM complaints c
       JOIN users u ON u.id = c.reporter_id
       LEFT JOIN orders o ON o.id = c.order_id
       WHERE c.target_seller_id = ?
       ORDER BY c.created_at DESC`
    )
    .all(sellerId);

  const reviews = db
    .prepare(
      `SELECT r.id, r.product_id AS productId, p.title AS productTitle, u.full_name AS buyerName,
              r.rating, r.comment, r.seller_response AS sellerResponse, r.created_at AS createdAt
       FROM reviews r
       JOIN products p ON p.id = r.product_id
       JOIN users u ON u.id = r.buyer_id
       WHERE p.seller_id = ?
       ORDER BY r.created_at DESC`
    )
    .all(sellerId);

  return res.json({ complaints, reviews });
});

sellerRouter.post('/complaints/:id/respond', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid complaint ID.' });
  const response = sanitizeText(req.body?.response, 1000);
  if (!response) return res.status(400).json({ error: 'Response text is required.' });

  const upd = db
    .prepare(
      `UPDATE complaints SET seller_response = ?, updated_at = datetime('now') WHERE id = ? AND target_seller_id = ?`
    )
    .run(response, id, sellerId);
  if (upd.changes === 0) return res.status(404).json({ error: 'Complaint not found.' });
  return res.json({ message: 'Response saved.' });
});

sellerRouter.post('/reviews/:id/respond', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const id = parsePositiveIntId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid review ID.' });
  const response = sanitizeText(req.body?.response, 800);
  if (!response) return res.status(400).json({ error: 'Reply text is required.' });

  const review = db
    .prepare(
      `SELECT r.id FROM reviews r JOIN products p ON p.id = r.product_id WHERE r.id = ? AND p.seller_id = ?`
    )
    .get(id, sellerId);
  if (!review) return res.status(404).json({ error: 'Review not found.' });

  db.prepare(`UPDATE reviews SET seller_response = ? WHERE id = ?`).run(response, id);
  return res.json({ message: 'Reply published.' });
});

sellerRouter.get('/messages', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;

  const buyers = db
    .prepare(
      `SELECT DISTINCT u.id AS buyerId, u.full_name AS buyerName, u.phone AS buyerPhone
       FROM seller_messages sm
       JOIN users u ON u.id = sm.buyer_id
       WHERE sm.seller_id = ?`
    )
    .all(sellerId) as Array<{ buyerId: number; buyerName: string; buyerPhone: string | null }>;

  const msgStmt = db.prepare(
    `SELECT sm.id, sm.buyer_id AS buyerId, sm.seller_id AS sellerId, sm.sender_id AS senderId,
            sm.product_id AS productId, p.title AS productTitle,
            sm.order_id AS orderId, o.order_reference AS orderReference,
            sm.message, sm.is_read AS isRead, sm.created_at AS createdAt
     FROM seller_messages sm
     LEFT JOIN products p ON p.id = sm.product_id
     LEFT JOIN orders o ON o.id = sm.order_id
     WHERE sm.seller_id = ? AND sm.buyer_id = ?
     ORDER BY sm.created_at ASC, sm.id ASC`
  );

  const conversations = buyers.map((b) => {
    const messages = msgStmt.all(sellerId, b.buyerId) as Array<Record<string, any>>;
    const unreadCount = messages.filter((m) => m.senderId !== sellerId && !m.isRead).length;
    const last = messages[messages.length - 1];
    const buyerFirstName = b.buyerName.trim().split(/\s+/)[0] || b.buyerName;
    return {
      buyerId: b.buyerId,
      buyerName: buyerFirstName,
      buyerPhone: b.buyerPhone || '',
      unreadCount,
      lastMessage: last ? last.message : '',
      lastAt: last ? last.createdAt : null,
      messages: messages.map((m) => ({
        ...m,
        isRead: Boolean(m.isRead),
      })),
    };
  });

  conversations.sort((a, b) => String(b.lastAt || '').localeCompare(String(a.lastAt || '')));
  return res.json({ conversations });
});

sellerRouter.post('/messages/:buyerId', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const buyerId = parsePositiveIntId(req.params.buyerId);
  const productId = req.body?.productId ? parsePositiveIntId(req.body.productId) : null;
  const orderId = req.body?.orderId ? parsePositiveIntId(req.body.orderId) : null;
  const message = sanitizeText(req.body?.message, 1200);

  if (!buyerId) {
    return res.status(400).json({ error: 'Valid buyer is required.' });
  }
  if (req.body?.productId && !productId) {
    return res.status(400).json({ error: 'Invalid product reference.' });
  }
  if (req.body?.orderId && !orderId) {
    return res.status(400).json({ error: 'Invalid order reference.' });
  }
  if (!message) {
    return res.status(400).json({ error: 'Please write a reply message.' });
  }

  const buyerRow = db
    .prepare(`SELECT id FROM users WHERE id = ? AND role = 'buyer' AND account_status != 'Suspended'`)
    .get(buyerId);
  if (!buyerRow) {
    return res.status(404).json({ error: 'Buyer account not found.' });
  }

  const hasPriorInteraction =
    db
      .prepare(`SELECT id FROM seller_messages WHERE buyer_id = ? AND seller_id = ? LIMIT 1`)
      .get(buyerId, sellerId) ||
    db
      .prepare(`SELECT id FROM orders WHERE buyer_id = ? AND seller_id = ? LIMIT 1`)
      .get(buyerId, sellerId);
  if (!hasPriorInteraction) {
    return res.status(403).json({
      error: 'You can only reply to buyers who have placed an order or started a conversation with your store.',
    });
  }

  if (productId) {
    const ownedProd = db
      .prepare(`SELECT id FROM products WHERE id = ? AND seller_id = ?`)
      .get(productId, sellerId);
    if (!ownedProd) {
      return res.status(400).json({ error: 'Referenced product does not belong to your store.' });
    }
  }
  if (orderId) {
    const ownedOrd = db
      .prepare(`SELECT id FROM orders WHERE id = ? AND buyer_id = ? AND seller_id = ?`)
      .get(orderId, buyerId, sellerId);
    if (!ownedOrd) {
      return res.status(400).json({ error: 'Referenced order does not match this buyer and your store.' });
    }
  }

  const profile = getSellerProfileRow(sellerId);
  const sellerDisplay = profile?.business_name || req.authUser!.fullName;

  const info = db
    .prepare(
      `INSERT INTO seller_messages (buyer_id, seller_id, sender_id, product_id, order_id, message)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(buyerId, sellerId, sellerId, productId, orderId, message);

  db.prepare(
    `UPDATE seller_messages SET is_read = 1
     WHERE buyer_id = ? AND seller_id = ? AND sender_id != ? AND is_read = 0`
  ).run(buyerId, sellerId, sellerId);

  createNotification({
    userId: buyerId,
    title: `Reply from ${sellerDisplay}`,
    message: message.slice(0, 140),
    link: `/buyer-dashboard?tab=messages&sellerId=${sellerId}`,
    type: 'seller_message',
  });

  return res.status(201).json({
    message: 'Reply sent to buyer.',
    id: Number(info.lastInsertRowid),
  });
});

sellerRouter.post('/messages/:buyerId/read', (req: Request, res: Response) => {
  const sellerId = req.authUser!.id;
  const buyerId = parsePositiveIntId(req.params.buyerId);
  if (!buyerId) {
    return res.status(400).json({ error: 'Invalid buyer.' });
  }
  db.prepare(
    `UPDATE seller_messages SET is_read = 1
     WHERE buyer_id = ? AND seller_id = ? AND sender_id != ? AND is_read = 0`
  ).run(buyerId, sellerId, sellerId);
  return res.json({ ok: true });
});
