from collections.abc import Callable
from dataclasses import dataclass

import jwt
from fastapi import HTTPException, Request

ROLES = ("farmer", "expert", "fpo_manager", "admin")


@dataclass(frozen=True)
class Principal:
    user_id: str
    roles: tuple[str, ...]


class Verifier:
    """Verifies access tokens locally against the auth service's JWKS (cached; refetched on unknown kid)."""

    def __init__(
        self,
        jwks_url: str,
        issuer: str,
        audience: str,
        key_resolver: Callable[[str], object] | None = None,
    ):
        self._issuer = issuer
        self._audience = audience
        if key_resolver is None:
            client = jwt.PyJWKClient(jwks_url, cache_keys=True, lifespan=300)
            key_resolver = lambda token: client.get_signing_key_from_jwt(token).key
        self._resolve = key_resolver

    def verify(self, token: str) -> Principal:
        claims = jwt.decode(
            token,
            self._resolve(token),
            algorithms=["EdDSA"],  # pinned: never let the token choose its algorithm
            issuer=self._issuer,
            audience=self._audience,
            options={"require": ["exp", "sub", "iss", "aud"]},
        )
        roles = tuple(r for r in claims.get("roles", []) if r in ROLES)
        return Principal(user_id=claims["sub"], roles=roles)


def require_auth(verifier: Verifier, roles: tuple[str, ...] | None = None):
    """FastAPI dependency mirroring node-common's requireAuth."""

    def dependency(request: Request) -> Principal:
        header = request.headers.get("authorization", "")
        if not header.startswith("Bearer "):
            raise HTTPException(401, "unauthenticated")
        try:
            principal = verifier.verify(header.removeprefix("Bearer "))
        except jwt.PyJWTError:  # includes JWKS fetch/kid errors
            raise HTTPException(401, "invalid_token") from None
        if roles and not set(roles) & set(principal.roles):
            raise HTTPException(403, "forbidden")
        return principal

    return dependency
