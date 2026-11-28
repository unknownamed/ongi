import { OAuth2Client } from 'google-auth-library';

export function googleIdentity(clientId) {
  if (!clientId) return undefined;
  if (!/^[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new Error('Invalid ONGI_GOOGLE_CLIENT_ID');
  }
  const client = new OAuth2Client(clientId);
  return {
    clientId,
    async verify(credential) {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
      return ticket.getPayload()?.sub;
    },
  };
}
