import time

import jwt
import pytest
from agriex_common import Verifier
from agriex_intelligence.main import create_app
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient

KEY = Ed25519PrivateKey.generate()
OTHER = Ed25519PrivateKey.generate()


def token(key=KEY, alg="EdDSA", **overrides) -> str:
    claims = {
        "sub": "u1",
        "roles": ["farmer"],
        "iss": "agriex-auth",
        "aud": "agriex",
        "exp": int(time.time()) + 300,
    }
    claims.update(overrides)
    return jwt.encode(claims, key, algorithm=alg)


@pytest.fixture
def client():
    verifier = Verifier("unused", "agriex-auth", "agriex", key_resolver=lambda _t: KEY.public_key())
    with TestClient(create_app(verifier, reindex=False)) as c:
        yield c


BODY = {"crop": "paddy", "question": "Brown spots on leaves after rain"}


def test_advice_requires_token(client):
    assert client.post("/advice", json=BODY).status_code == 401


def test_advice_with_valid_token_escalates_when_no_guide_covers_it(client):
    r = client.post("/advice", json=BODY, headers={"authorization": f"Bearer {token()}"})
    assert r.status_code == 200
    data = r.json()
    assert data["escalate_to_expert"] is True and data["sources"] == [] and data["grounding"] == 0


@pytest.mark.parametrize(
    "bad",
    [
        token(key=OTHER),  # signed by someone else
        token(aud="other"),
        token(iss="other"),
        token(exp=int(time.time()) - 10),
        token(key="secret", alg="HS256"),  # algorithm confusion attempt
    ],
)
def test_rejects_bad_tokens(client, bad):
    assert (
        client.post("/advice", json=BODY, headers={"authorization": f"Bearer {bad}"}).status_code
        == 401
    )


def test_validates_body(client):
    r = client.post(
        "/advice",
        json={"crop": "", "question": "x"},
        headers={"authorization": f"Bearer {token()}"},
    )
    assert r.status_code == 422
