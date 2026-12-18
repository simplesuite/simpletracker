export const STRIPE_CHECKOUT_HOST = 'checkout.stripe.com';
export const STRIPE_PORTAL_HOST = 'billing.stripe.com';

/**
 * Validates a server-provided Stripe URL and returns its normalised href.
 * Throws unless it is a string https URL on exactly `allowedHost` with no port or credentials.
 */
export function validateStripeUrl(value: unknown, allowedHost: string): string {
    if (typeof value !== 'string' || !value) throw new Error('No Stripe URL returned from server');
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new Error('Invalid Stripe redirect URL');
    }
    if (url.protocol !== 'https:' || url.hostname !== allowedHost || url.port || url.username || url.password) {
        throw new Error('Unexpected Stripe redirect destination');
    }
    return url.href;
}
