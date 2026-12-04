import { getVendorReturns, respondToReturn } from '../controllers/vendorReturns.controller';
import { getFactoryOrder, setReadyDate, productionPhotoUploadUrl, addProductionPhoto, recordHandover } from '../controllers/factoryOrder.controller';
import { Router } from 'express';
import {
  getVendorProfile,
  updateVendorProfile,
  getVendorDashboardSummary,
  getVendorOrders,
  getVendorShipment,
  dispatchShipment,
  advanceShipmentStatus,
  getVendorPayments, getVendorStatement,
  getVendorPayoutAccount,
  saveVendorPayoutAccount,
} from '../controllers/vendor.controller';
import { requireVendor } from '../middleware/auth.middleware';
import { requestShipmentCancellation, getShipmentCancellation } from '../controllers/cancellations.controller';
import { validate } from '../middleware/validate';
import { updateVendorProfileSchema } from '../schemas/auth.schema';
import { getVendorSettings, saveVendorShipping, saveVendorLanguage, documentUploadUrl, saveVendorDocument } from '../controllers/vendorSettings.controller';

const router = Router();

// All vendor routes require authenticated user with role='vendor'
router.get('/profile', requireVendor, getVendorProfile);
router.put('/profile', requireVendor, validate(updateVendorProfileSchema), updateVendorProfile);
router.get('/dashboard-summary', requireVendor, getVendorDashboardSummary);

// Country-aware settings: shipping, legal documents (controllers/vendorSettings.controller.ts)
router.get('/settings',              requireVendor, getVendorSettings);
router.put('/settings/shipping',     requireVendor, saveVendorShipping);
router.put('/settings/language',     requireVendor, saveVendorLanguage);
router.post('/documents/upload-url', requireVendor, documentUploadUrl);
router.post('/documents',            requireVendor, saveVendorDocument);

// Earnings and payouts
router.get('/payments',        requireVendor, getVendorPayments);
router.get('/statement',       requireVendor, getVendorStatement);
router.get('/returns',          requireVendor, getVendorReturns);
router.post('/returns/:id/response', requireVendor, respondToReturn);
router.get('/payout-account',  requireVendor, getVendorPayoutAccount);
router.put('/payout-account',  requireVendor, saveVendorPayoutAccount);

  router.get('/orders',                       requireVendor, getVendorOrders);
  router.get('/orders/:shipmentId/cancellation',  requireVendor, getShipmentCancellation);
  router.post('/orders/:shipmentId/cancellation', requireVendor, requestShipmentCancellation);
  router.get('/orders/:shipmentId',           requireVendor, getVendorShipment);
  router.post('/orders/:shipmentId/dispatch', requireVendor, dispatchShipment);
  router.post('/orders/:shipmentId/status',   requireVendor, advanceShipmentStatus);
  router.get('/orders/:shipmentId/factory',             requireVendor, getFactoryOrder);
  router.put('/orders/:shipmentId/ready-date',          requireVendor, setReadyDate);
  router.post('/orders/:shipmentId/photos/upload-url',  requireVendor, productionPhotoUploadUrl);
  router.post('/orders/:shipmentId/photos',             requireVendor, addProductionPhoto);
  router.post('/orders/:shipmentId/handover',           requireVendor, recordHandover);

export default router;
