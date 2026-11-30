from __future__ import annotations

import logging
import os
import secrets
from pathlib import Path

import httpx
from fastapi import HTTPException, UploadFile, status

from app.core.config import IS_VERCEL, get_settings

logger = logging.getLogger("dineos.storage")

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB


async def save_uploaded_image(tenant_id: str, category: str, file: UploadFile) -> str:
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only JPEG, PNG, and WebP images are permitted.",
        )
    data = await file.read()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Image exceeds the 5 MB size limit.",
        )
    if len(data) < 8:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty or invalid.")

    # Verify magic bytes
    valid_magic = (
        data.startswith(b"\xff\xd8\xff")  # JPEG
        or data.startswith(b"\x89PNG\r\n\x1a\n")  # PNG
        or (data.startswith(b"RIFF") and b"WEBP" in data[:16])  # WEBP
    )
    if not valid_magic:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File header does not match an allowed image type.")

    settings = get_settings()
    ext = ALLOWED_IMAGE_TYPES[content_type]
    filename = f"{secrets.token_hex(16)}{ext}"
    rel_dir = Path(tenant_id) / category

    # Use Vercel Blob automatically when BLOB_READ_WRITE_TOKEN is configured (persistent global CDN)
    blob_token = os.environ.get("BLOB_READ_WRITE_TOKEN", "").strip()
    if blob_token:
        blob_path = f"dineos/{rel_dir.as_posix()}/{filename}"
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.put(
                f"https://blob.vercel-storage.com/{blob_path}",
                params={"pathname": blob_path},
                content=data,
                headers={
                    "Authorization": f"Bearer {blob_token}",
                    "Content-Type": content_type,
                    "x-content-type": content_type,
                    "x-api-version": "12",
                    "x-vercel-blob-access": "public",
                    "x-add-random-suffix": "0",
                },
            )
            if resp.status_code < 300:
                payload = resp.json()
                if payload.get("url"):
                    return str(payload["url"])
            logger.error("Vercel Blob upload failed (status=%s): %s", resp.status_code, resp.text[:300])
            if IS_VERCEL:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Image upload to cloud storage failed. Please retry shortly.",
                )

    target_dir = Path(settings.LOCAL_UPLOAD_DIR) / rel_dir
    target_dir.mkdir(parents=True, exist_ok=True)
    target_path = target_dir / filename
    target_path.write_bytes(data)

    return f"/uploads/{rel_dir.as_posix()}/{filename}"
