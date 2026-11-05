import { HttpError } from '../lib/httpError.js';

/** Response header carrying a re-issued session token after the sealed GitHub token was renewed. */
export const SESSION_HEADER = 'X-Session-Token';
/** Renew a GitHub token this long before it expires. */
const RENEW_MS = 60_000;

/**
 * /github/* — forwards allowed GitHub REST calls for the signed-in user.
 *  - GitHub login: with the user's own GitHub token (sealed in the session; renewed here when it
 *    expires — the new session token comes back in the X-Session-Token header);
 *  - any other login (university, Keycloak, …): on behalf of the user via the GitHub App,
 *    with an attribution line on every write.
 */
export function createGitHubController({ services }) {
  const { githubProxy, tokens, providers } = services;

  async function userToken(req, res) {
    const session = req.session;
    if (!session.gh) return undefined;
    const gh = tokens.unseal(session.gh);
    if (!gh.expiresAt || gh.expiresAt - RENEW_MS > Date.now()) return gh.accessToken;

    const github = providers.get('github');
    if (!github || !gh.refreshToken) throw new HttpError(401, 'session_expired', 'Your GitHub sign-in has expired. Please sign in again.');
    const renewed = await github.refresh(gh.refreshToken);
    const sealed = tokens.seal(renewed, Math.max(60, session.exp - Math.floor(Date.now() / 1000)));
    res.setHeader(SESSION_HEADER, tokens.signSession({ ...session, gh: sealed }, { keepExpiry: true }));
    return renewed.accessToken;
  }

  return {
    async proxy(req, res) {
      const out = await githubProxy.forward({
        method: req.method,
        path: req.path,
        query: req.query,
        body: req.body,
        user: { login: req.session.login, name: req.session.name, providerLabel: req.session.providerLabel },
        userToken: await userToken(req, res),
      });
      res.status(out.status).type(out.contentType).send(out.body);
    },
  };
}
