"""
Import a guide:

  uv run --package agriex-intelligence python -m agriex_intelligence.ingest guide.pdf \
    --title "Rice: package of practices" --publisher "ICAR-NRRI" \
    --url https://... --licence "Govt. open data" --crop paddy
"""

import argparse
import asyncio
import json
from pathlib import Path

from pymongo import AsyncMongoClient

from .corpus import KINDS, DocumentMeta, ensure_indexes, ingest
from .settings import settings


async def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("file", type=Path)
    ap.add_argument("--title", required=True)
    ap.add_argument("--publisher", required=True)
    ap.add_argument("--url", required=True)
    ap.add_argument("--licence", required=True)
    ap.add_argument("--crop", action="append", required=True, help="repeat for several crops")
    ap.add_argument("--kind", choices=KINDS, default="extension_guide")
    ap.add_argument("--language", default="en")
    a = ap.parse_args()
    meta = DocumentMeta(
        a.title, a.publisher, a.url, a.licence, tuple(c.lower() for c in a.crop), a.kind, a.language
    )
    mongo = AsyncMongoClient(
        settings.mongodb_uri_intelligence, tz_aware=True, w="majority", journal=True
    )
    db = mongo.get_default_database()
    await ensure_indexes(db)
    print(json.dumps(await ingest(db, a.file, meta)))
    await mongo.close()


asyncio.run(main())
