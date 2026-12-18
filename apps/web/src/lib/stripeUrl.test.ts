import { describe, it, expect } from 'vitest';
import { validateStripeUrl } from './stripeUrl';

const CO = 'checkout.stripe.com';
const BP = 'billing.stripe.com';

describe('validateStripeUrl', () => {
    it('accepts valid https URLs on the exact host', () => {
        expect(validateStripeUrl('https://checkout.stripe.com/c/pay/cs_test_1#frag', CO)).toBe('https://checkout.stripe.com/c/pay/cs_test_1#frag');
        expect(validateStripeUrl('https://billing.stripe.com/p/session/abc', BP)).toBe('https://billing.stripe.com/p/session/abc');
    });
    it('rejects the wrong Stripe host', () => {
        expect(() => validateStripeUrl('https://billing.stripe.com/x', CO)).toThrow();
        expect(() => validateStripeUrl('https://checkout.stripe.com/x', BP)).toThrow();
    });
    it('rejects http', () => {
        expect(() => validateStripeUrl('http://checkout.stripe.com/x', CO)).toThrow();
    });
    it('rejects userinfo', () => {
        expect(() => validateStripeUrl('https://user:pw@checkout.stripe.com/x', CO)).toThrow();
        expect(() => validateStripeUrl('https://checkout.stripe.com@evil.com/x', CO)).toThrow();
    });
    it('rejects ports', () => {
        expect(() => validateStripeUrl('https://checkout.stripe.com:8443/x', CO)).toThrow();
    });
    it('rejects lookalike hosts', () => {
        expect(() => validateStripeUrl('https://checkout.stripe.com.evil.com/x', CO)).toThrow();
        expect(() => validateStripeUrl('https://evilcheckout.stripe.com/x', CO)).toThrow();
        expect(() => validateStripeUrl('https://evil.com/checkout.stripe.com', CO)).toThrow();
    });
    it('rejects other schemes and unparsable strings', () => {
        expect(() => validateStripeUrl('javascript:alert(1)', CO)).toThrow();
        expect(() => validateStripeUrl('/relative', CO)).toThrow();
    });
    it('rejects non-string input', () => {
        for (const v of [undefined, null, 42, {}, ['https://checkout.stripe.com/x'], '']) {
            expect(() => validateStripeUrl(v, CO)).toThrow();
        }
    });
});
