import logging
import smtplib
import socket
from email.message import EmailMessage
from typing import Optional

from app.core.config import settings

logger = logging.getLogger("vinxa.email")


class _IPv4SMTP(smtplib.SMTP):
    """SMTP client that prefers IPv4 to avoid IPv6 Errno 101 on cloud hosts like Render."""

    def _get_socket(self, host, port, timeout):
        infos = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)
        if not infos:
            return super()._get_socket(host, port, timeout)
        af, socktype, proto, _, sa = infos[0]
        sock = socket.socket(af, socktype, proto)
        if timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
            sock.settimeout(timeout)
        sock.connect(sa)
        return sock


class _IPv4SMTP_SSL(smtplib.SMTP_SSL):
    """SMTP_SSL client that prefers IPv4 while preserving TLS server_hostname."""

    def _get_socket(self, host, port, timeout):
        infos = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)
        if not infos:
            return super()._get_socket(host, port, timeout)
        af, socktype, proto, _, sa = infos[0]
        sock = socket.socket(af, socktype, proto)
        if timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
            sock.settimeout(timeout)
        sock.connect(sa)
        return self.context.wrap_socket(sock, server_hostname=self._host)


class EmailNotConfiguredError(RuntimeError):
    """Raised when real SMTP credentials are not configured."""


class EmailDeliveryError(RuntimeError):
    """Raised when SMTP fails to deliver the email."""


def _send_email(to_email: str, subject: str, text_body: str, html_body: str) -> None:
    if not settings.is_smtp_configured:
        raise EmailNotConfiguredError(
            "Real email sending is not configured yet. Set SMTP_USER and SMTP_PASSWORD (e.g. a Gmail App Password) in backend/.env."
        )

    from_addr = settings.SMTP_FROM_EMAIL.strip() or settings.SMTP_USER.strip()
    from_name = settings.SMTP_FROM_NAME.strip() or "VINXA AI"

    if settings.RESEND_API_KEY.strip():
        import httpx

        resend_from = settings.RESEND_FROM_EMAIL.strip() or f"{from_name} <onboarding@resend.dev>"
        try:
            resp = httpx.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {settings.RESEND_API_KEY.strip()}",
                    "Content-Type": "application/json",
                },
                json={
                    "from": resend_from,
                    "to": [to_email],
                    "subject": subject,
                    "text": text_body,
                    "html": html_body,
                },
                timeout=10.0,
            )
            resp.raise_for_status()
            logger.info("Sent email '%s' to %s via Resend HTTPS", subject, to_email)
            return
        except Exception as exc:
            logger.error("Resend HTTPS email failed for %s: %s", to_email, exc)
            raise EmailDeliveryError(f"Failed to send email via Resend: {exc}") from exc

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{from_name} <{from_addr}>"
    msg["To"] = to_email
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    try:
        if settings.SMTP_PORT == 465:
            with _IPv4SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=5) as server:
                server.login(settings.SMTP_USER.strip(), settings.SMTP_PASSWORD.strip())
                server.send_message(msg)
        else:
            try:
                with _IPv4SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=5) as server:
                    server.ehlo()
                    if settings.SMTP_USE_TLS:
                        server.starttls()
                        server.ehlo()
                    server.login(settings.SMTP_USER.strip(), settings.SMTP_PASSWORD.strip())
                    server.send_message(msg)
            except (OSError, TimeoutError):
                # Fallback to implicit SSL on port 465 over IPv4 if port 587 is blocked
                with _IPv4SMTP_SSL(settings.SMTP_HOST, 465, timeout=5) as server:
                    server.login(settings.SMTP_USER.strip(), settings.SMTP_PASSWORD.strip())
                    server.send_message(msg)
        logger.info("Sent email '%s' to %s", subject, to_email)
    except smtplib.SMTPAuthenticationError as exc:
        logger.error("SMTP authentication failed: %s", exc)
        raise EmailDeliveryError(
            "SMTP authentication failed. Check SMTP_USER and your Gmail App Password in backend/.env."
        ) from exc
    except Exception as exc:
        logger.error("Failed to send email to %s: %s", to_email, exc)
        raise EmailDeliveryError(f"Failed to send email: {exc}") from exc


def _wrap_html(title: str, subtitle: str, body_html: str) -> str:
    return f"""
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background-color:#080B14;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#E2E8F0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:520px;background-color:#0F1629;border:1px solid rgba(255,255,255,0.1);border-radius:16px;padding:32px;">
          <tr>
            <td style="text-align:center;padding-bottom:20px;">
              <div style="display:inline-block;padding:8px 16px;border-radius:10px;background:linear-gradient(135deg,#2563EB,#7C3AED);color:#FFFFFF;font-weight:700;font-size:16px;letter-spacing:0.5px;">
                VINXA AI
              </div>
              <h1 style="margin:18px 0 6px;font-size:22px;color:#FFFFFF;">{title}</h1>
              <p style="margin:0;font-size:14px;color:#94A3B8;">{subtitle}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 0;font-size:14px;line-height:1.6;color:#CBD5E1;">
              {body_html}
            </td>
          </tr>
          <tr>
            <td style="padding-top:24px;border-top:1px solid rgba(255,255,255,0.08);text-align:center;font-size:12px;color:#64748B;">
              VINXA AI – Autonomous Meeting Intelligence Platform<br/>
              If you did not request this email, you can safely ignore it.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
""".strip()


def send_verification_otp_email(to_email: str, full_name: str, otp_code: str) -> None:
    name = full_name or "there"
    subject = f"{otp_code} is your VINXA AI verification code"
    text_body = (
        f"Hi {name},\n\n"
        f"Welcome to VINXA AI! Your email verification code is: {otp_code}\n\n"
        f"This code expires in 10 minutes.\n"
    )
    body_html = f"""
      <p>Hi <strong>{name}</strong>,</p>
      <p>Use the verification code below to activate your VINXA AI account:</p>
      <div style="margin:24px 0;text-align:center;">
        <span style="display:inline-block;padding:14px 28px;font-size:28px;font-weight:700;letter-spacing:8px;color:#FFFFFF;background-color:#1E293B;border:1px solid #3B82F6;border-radius:12px;font-family:monospace;">
          {otp_code}
        </span>
      </div>
      <p style="font-size:13px;color:#94A3B8;text-align:center;">This code expires in <strong>10 minutes</strong>.</p>
    """
    _send_email(
        to_email,
        subject,
        text_body,
        _wrap_html("Verify your email", "Complete your VINXA AI account setup", body_html),
    )


def send_login_otp_email(to_email: str, full_name: str, otp_code: str) -> None:
    name = full_name or "there"
    subject = f"{otp_code} is your VINXA AI sign-in code"
    text_body = (
        f"Hi {name},\n\n"
        f"Your one-time sign-in code for VINXA AI is: {otp_code}\n\n"
        f"This code expires in 10 minutes.\n"
    )
    body_html = f"""
      <p>Hi <strong>{name}</strong>,</p>
      <p>Use this one-time code to sign in to your VINXA AI workspace:</p>
      <div style="margin:24px 0;text-align:center;">
        <span style="display:inline-block;padding:14px 28px;font-size:28px;font-weight:700;letter-spacing:8px;color:#FFFFFF;background-color:#1E293B;border:1px solid #7C3AED;border-radius:12px;font-family:monospace;">
          {otp_code}
        </span>
      </div>
      <p style="font-size:13px;color:#94A3B8;text-align:center;">This code expires in <strong>10 minutes</strong>.</p>
    """
    _send_email(
        to_email,
        subject,
        text_body,
        _wrap_html("Your Sign-In Code", "One-time passwordless login", body_html),
    )


def send_password_reset_email(
    to_email: str,
    full_name: str,
    reset_token: str,
    frontend_base_url: Optional[str] = None,
) -> None:
    name = full_name or "there"
    base_url = (frontend_base_url or settings.FRONTEND_URL).rstrip("/")
    reset_link = f"{base_url}/reset-password?token={reset_token}"
    subject = "Reset your VINXA AI password"
    text_body = (
        f"Hi {name},\n\n"
        f"Click the link below to reset your VINXA AI password:\n{reset_link}\n\n"
        f"Or enter this reset token: {reset_token}\n\n"
        f"If you did not request a password reset, ignore this email.\n"
    )
    body_html = f"""
      <p>Hi <strong>{name}</strong>,</p>
      <p>We received a request to reset your VINXA AI password. Click the button below to set a new password:</p>
      <div style="margin:24px 0;text-align:center;">
        <a href="{reset_link}" style="display:inline-block;padding:12px 24px;background:linear-gradient(135deg,#2563EB,#7C3AED);color:#FFFFFF;text-decoration:none;font-weight:600;border-radius:10px;">
          Reset Password
        </a>
      </div>
      <p style="font-size:12px;color:#94A3B8;">Or copy this token manually:</p>
      <div style="padding:10px 12px;background:#0B101E;border:1px solid rgba(255,255,255,0.1);border-radius:8px;font-family:monospace;font-size:12px;color:#93C5FD;word-break:break-all;">
        {reset_token}
      </div>
    """
    _send_email(
        to_email,
        subject,
        text_body,
        _wrap_html("Reset your password", "VINXA AI Account Recovery", body_html),
    )


def send_followup_email(to_email: str, subject: str, body_text: str, meeting_title: str) -> None:
    escaped = (
        body_text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\n", "<br/>")
    )
    body_html = f'<div style="white-space:normal;line-height:1.65;">{escaped}</div>'
    _send_email(
        to_email,
        subject,
        body_text,
        _wrap_html(f"Meeting Follow-Up: {meeting_title}", "Evidence-backed summary & action items", body_html),
    )
