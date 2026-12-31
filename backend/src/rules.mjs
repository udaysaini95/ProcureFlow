import { HttpError } from './httpUtils.mjs';

export const COST_CENTERS = [
  { code: 'CC-ENG-101', name: 'Cloud & Platform Engineering', annualBudget: 250000, spent: 112400, ownerEmail: 'maya.patel@contoso-ops.internal' },
  { code: 'CC-SEC-204', name: 'Security & Compliance', annualBudget: 140000, spent: 58900, ownerEmail: 'alex.chen@contoso-ops.internal' },
  { code: 'CC-MKT-302', name: 'Growth & Field Marketing', annualBudget: 110000, spent: 84200, ownerEmail: 'sara.kim@contoso-ops.internal' },
  { code: 'CC-OPS-410', name: 'IT Workplace & Support', annualBudget: 95000, spent: 31500, ownerEmail: 'david.ross@contoso-ops.internal' }
];

export const THRESHOLDS = {
  AUTO_APPROVE_MAX: 500,
  MANAGER_MAX: 5000
};

/**
 * Validates incoming purchase/vendor onboarding request against business & compliance rules.
 */
export function validateRequestPayload(body) {
  const errors = [];
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const vendorName = typeof body.vendorName === 'string' ? body.vendorName.trim() : '';
  const vendorEmail = typeof body.vendorEmail === 'string' ? body.vendorEmail.trim() : '';
  const category = typeof body.category === 'string' ? body.category.trim() : '';
  const costCenter = typeof body.costCenter === 'string' ? body.costCenter.trim() : '';
  const requesterEmail = typeof body.requesterEmail === 'string' ? body.requesterEmail.trim() : '';
  const justification = typeof body.justification === 'string' ? body.justification.trim() : '';
  const amount = Number(body.amount);

  if (title.length < 4 || title.length > 140) errors.push('title must be between 4 and 140 characters.');
  if (vendorName.length < 2) errors.push('vendorName is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(vendorEmail)) errors.push('vendorEmail must be a valid email.');
  if (!['SaaS License', 'Cloud Infrastructure', 'Hardware', 'Consulting'].includes(category)) {
    errors.push('category must be one of: SaaS License, Cloud Infrastructure, Hardware, Consulting.');
  }
  const cc = COST_CENTERS.find((c) => c.code === costCenter);
  if (!cc) errors.push(`costCenter '${costCenter}' is not an active cost center.`);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail)) errors.push('requesterEmail must be a valid email.');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 500000) {
    errors.push('amount must be a positive number up to 500000.');
  }
  if (justification.length < 10) errors.push('justification must be at least 10 characters.');

  if (errors.length > 0) {
    throw new HttpError(422, 'Business Rule Validation Failed', errors.join(' '), 'VALIDATION_ERROR', { errors });
  }

  return {
    title,
    vendorName,
    vendorEmail,
    category,
    costCenter,
    costCenterRecord: cc,
    requesterEmail,
    amount: Math.round(amount * 100) / 100,
    currency: body.currency === 'EUR' || body.currency === 'GBP' ? body.currency : 'USD',
    justification,
    hasSecurityReview: Boolean(body.hasSecurityReview),
    isNewVendor: Boolean(body.isNewVendor)
  };
}

/**
 * Evaluates risk score, budget availability, and tiered Power Automate approval routing.
 */
export function evaluateRoutingAndRisk(validated, costCenterState) {
  const remainingBudget = costCenterState.annualBudget - costCenterState.spent;
  const budgetAvailable = remainingBudget >= validated.amount;

  let riskScore = 10;
  const riskFactors = [];
  if (validated.isNewVendor) {
    riskScore += 30;
    riskFactors.push('New vendor onboarding requires compliance verification');
  }
  if (validated.category === 'SaaS License' && !validated.hasSecurityReview) {
    riskScore += 25;
    riskFactors.push('SaaS purchase missing SOC2/Security review flag');
  }
  if (validated.amount > THRESHOLDS.MANAGER_MAX) {
    riskScore += 25;
    riskFactors.push('High-value spend (> $5,000) triggers Finance + VP tier');
  }
  if (!budgetAvailable) {
    riskScore += 40;
    riskFactors.push(`Exceeds remaining cost center budget ($${remainingBudget.toFixed(2)})`);
  }

  const riskLevel = riskScore >= 60 ? 'HIGH' : riskScore >= 30 ? 'MEDIUM' : 'LOW';

  let approvalTier;
  let requiredApprovers = [];
  let initialStatus = 'PENDING_APPROVAL';

  if (!budgetAvailable) {
    approvalTier = 'FINANCE_EXCEPTION';
    requiredApprovers = ['manager@contoso-ops.internal', 'finance-controller@contoso-ops.internal'];
  } else if (validated.amount <= THRESHOLDS.AUTO_APPROVE_MAX && !validated.isNewVendor && riskLevel === 'LOW') {
    approvalTier = 'AUTO_APPROVED';
    requiredApprovers = [];
    initialStatus = 'APPROVED';
  } else if (validated.amount <= THRESHOLDS.MANAGER_MAX) {
    approvalTier = 'MANAGER_SINGLE';
    requiredApprovers = [costCenterState.ownerEmail];
  } else {
    approvalTier = 'FINANCE_AND_VP';
    requiredApprovers = [costCenterState.ownerEmail, 'finance-controller@contoso-ops.internal', 'vp-ops@contoso-ops.internal'];
  }

  return {
    budgetAvailable,
    remainingBudget,
    riskScore: Math.min(100, riskScore),
    riskLevel,
    riskFactors,
    approvalTier,
    requiredApprovers,
    initialStatus
  };
}
