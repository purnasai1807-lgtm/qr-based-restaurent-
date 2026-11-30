from __future__ import annotations

import html
import logging
import os

import httpx

logger = logging.getLogger("dineos.email")


def _send_resend_email(*, to_email: str, subject: str, html_body: str, text_body: str) -> bool:
    api_key = os.environ.get("RESEND_API_KEY", "").strip()
    if not api_key:
        logger.info("RESEND_API_KEY not configured; skipping outbound email to %s (%s).", to_email, subject)
        return False

    from_addr = os.environ.get("EMAIL_FROM", "").strip() or "DineOS <onboarding@resend.dev>"
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "from": from_addr,
                    "to": [to_email],
                    "subject": subject,
                    "html": html_body,
                    "text": text_body,
                },
            )
            if resp.status_code < 300:
                return True
            logger.error("Resend email delivery failed (status=%s): %s", resp.status_code, resp.text[:300])
            return False
    except Exception as exc:
        logger.error("Resend email request error: %s", exc)
        return False


def send_password_reset_email(*, to_email: str, full_name: str, reset_url: str) -> bool:
    safe_name = html.escape(full_name or "there")
    safe_url = html.escape(reset_url, quote=True)
    html_body = f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; color: #0f172a; background: #faf9f6; border-radius: 16px; border: 1px solid #e7e5e4;">
      <h2 style="margin: 0 0 12px; color: #0b6b63;">Reset your DineOS password</h2>
      <p style="font-size: 14px; line-height: 1.6; color: #334155;">Hi {safe_name},</p>
      <p style="font-size: 14px; line-height: 1.6; color: #334155;">
        We received a request to reset the password for your DineOS workspace account. Click the button below to choose a new password. This link expires in <strong>30 minutes</strong>.
      </p>
      <p style="margin: 24px 0;">
        <a href="{safe_url}" style="display: inline-block; padding: 12px 24px; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 700; border-radius: 12px; font-size: 14px;">
          Reset Password
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b; word-break: break-all;">Or copy this link: {safe_url}</p>
      <p style="font-size: 12px; color: #94a3b8; margin-top: 20px;">If you did not request a password reset, you can safely ignore this email.</p>
    </div>
    """
    text_body = (
        f"Hi {full_name},\n\n"
        f"Reset your DineOS password using the link below (valid for 30 minutes):\n{reset_url}\n\n"
        "If you did not request this, you can safely ignore this email."
    )
    return _send_resend_email(
        to_email=to_email,
        subject="Reset your DineOS password",
        html_body=html_body,
        text_body=text_body,
    )


def send_staff_invite_email(
    *, to_email: str, full_name: str, restaurant_name: str, role: str, invite_url: str
) -> bool:
    safe_name = html.escape(full_name or "Team Member")
    safe_rest = html.escape(restaurant_name or "DineOS Restaurant")
    safe_role = html.escape(role.replace("_", " ").title())
    safe_url = html.escape(invite_url, quote=True)
    html_body = f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; color: #0f172a; background: #faf9f6; border-radius: 16px; border: 1px solid #e7e5e4;">
      <h2 style="margin: 0 0 12px; color: #0b6b63;">You're invited to join {safe_rest}</h2>
      <p style="font-size: 14px; line-height: 1.6; color: #334155;">Hi {safe_name},</p>
      <p style="font-size: 14px; line-height: 1.6; color: #334155;">
        You have been invited to join <strong>{safe_rest}</strong> on DineOS as <strong>{safe_role}</strong>. Click below to set your password and open your console.
      </p>
      <p style="margin: 24px 0;">
        <a href="{safe_url}" style="display: inline-block; padding: 12px 24px; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 700; border-radius: 12px; font-size: 14px;">
          Accept Staff Invitation
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b; word-break: break-all;">Or copy this link: {safe_url}</p>
    </div>
    """
    text_body = (
        f"Hi {full_name},\n\n"
        f"You've been invited to join {restaurant_name} on DineOS as {role.replace('_', ' ').title()}.\n"
        f"Accept your invitation here: {invite_url}\n"
    )
    return _send_resend_email(
        to_email=to_email,
        subject=f"Invitation to join {restaurant_name} on DineOS",
        html_body=html_body,
        text_body=text_body,
    )
