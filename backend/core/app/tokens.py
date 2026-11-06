"""Two stateless primitives (safe with several replicas):
 - session tokens: HS256 JWTs the frontend sends as `Authorization: Bearer …`;
 - sealed blobs: AES-256-GCM encrypted JSON with an expiry, bound to a purpose (OAuth state cookie, login
   hand-off, the user's GitHub token inside the session). The purpose is authenticated data: a blob sealed for
   one purpose cannot be opened as another (e.g. the session's GitHub token is never accepted as a hand-off)."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import time
from typing import Any

import jwt
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .errors import ApiError

# Purposes of sealed blobs (domain separation)
OAUTH_STATE = "oauth-state"
HANDOFF = "handoff"
GITHUB_TOKEN = "github-token"


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


class TokenService:
    def __init__(self, secret: str, session_ttl_seconds: int):
        derive = lambda purpose: hashlib.sha256(f"{purpose}:{secret}".encode()).digest()  # noqa: E731
        self._sign_key = derive("session-jwt")
        self._aead = AESGCM(derive("seal"))
        self.session_ttl_seconds = session_ttl_seconds

    def sign_session(self, claims: dict[str, Any], keep_expiry: bool = False) -> str:
        """`keep_expiry`: re-issue with the same `exp` (after renewing the sealed GitHub token)."""
        iat = int(time.time())
        exp = claims["exp"] if keep_expiry and isinstance(claims.get("exp"), int) else iat + self.session_ttl_seconds
        payload = {k: v for k, v in claims.items() if v is not None} | {"iat": iat, "exp": exp}
        return jwt.encode(payload, self._sign_key, algorithm="HS256")

    def verify_session(self, token: str) -> dict[str, Any]:
        try:
            return jwt.decode(token, self._sign_key, algorithms=["HS256"], options={"require": ["exp"]})
        except jwt.ExpiredSignatureError:
            raise ApiError(401, "session_expired", "Session expired. Please sign in again.") from None
        except jwt.PyJWTError:
            raise ApiError(401, "invalid_token", "Session token is invalid.") from None

    def seal(self, payload: Any, ttl_seconds: int, purpose: str) -> str:
        iv = os.urandom(12)
        data = json.dumps({"p": payload, "e": int(time.time()) + ttl_seconds}).encode()
        return _b64(iv + self._aead.encrypt(iv, data, purpose.encode()))

    def unseal(self, sealed: str, purpose: str) -> Any:
        try:
            raw = _unb64(str(sealed))
            box = json.loads(self._aead.decrypt(raw[:12], raw[12:], purpose.encode()))
            if box["e"] < time.time():
                raise ValueError("expired")
            return box["p"]
        except Exception:
            raise ApiError(400, "invalid_or_expired", "Sign-in data is invalid or expired. Please try again.") from None
