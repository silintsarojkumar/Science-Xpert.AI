import smtplib
from email.message import EmailMessage
from typing import Tuple

from app.config.settings import settings
from app.core.database import logger


def send_email(to_email: str, subject: str, body_text: str, body_html: str = "") -> Tuple[bool, str]:
    """Send an email via configured SMTP.

    Honest delivery contract: never claims an email was delivered when SMTP
    is not configured or fails.
    """
    if not settings.smtp_configured:
        msg = "SMTP not configured (set SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM_EMAIL)."
        logger.warning("Email skipped to %s (%s): %s", to_email, subject, msg)
        return False, msg

    email = EmailMessage()
    email["From"] = f"{settings.SMTP_FROM_NAME} <{settings.SMTP_FROM_EMAIL}>"
    email["To"] = to_email
    email["Subject"] = subject
    email.set_content(body_text)
    if body_html:
        email.add_alternative(body_html, subtype="html")

    try:
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=12) as server:
            if settings.SMTP_USE_TLS:
                server.starttls()
            if settings.SMTP_USER and settings.SMTP_PASSWORD:
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.send_message(email)
        logger.info("Email delivered to %s (%s)", to_email, subject)
        return True, "Email sent successfully."
    except Exception as exc:
        logger.error("Email delivery failed to %s: %s", to_email, str(exc))
        return False, f"SMTP delivery failed: {type(exc).__name__}"


def notify_admin_helpdesk(name: str, user_email: str, subject: str, category: str, message: str) -> Tuple[bool, str]:
    body = (
        f"New Help Desk Query on Science Xpert.AI\n\n"
        f"From: {name} <{user_email}>\n"
        f"Category: {category}\n"
        f"Subject: {subject}\n\n"
        f"Message:\n{message}\n"
    )
    return send_email(settings.ADMIN_NOTIFICATION_EMAIL, f"[Help Desk] {subject}", body)


def notify_admin_review(name: str, user_email: str, feedback_type: str, rating: int, title: str, comment: str) -> Tuple[bool, str]:
    body = (
        f"New {feedback_type.title()} submitted on Science Xpert.AI\n\n"
        f"From: {name} <{user_email}>\n"
        f"Rating: {rating}/5\n"
        f"Title: {title}\n\n"
        f"Comment:\n{comment}\n"
    )
    return send_email(settings.ADMIN_NOTIFICATION_EMAIL, f"[{feedback_type.title()}] {title or 'New Feedback'}", body)


def send_verification_email(to_email: str, full_name: str, verify_url: str, purpose: str = "signup") -> Tuple[bool, str]:
    subject = "Verify your email — Science Xpert.AI" if purpose == "signup" else "Confirm your new email — Science Xpert.AI"
    body = (
        f"Hello {full_name},\n\n"
        f"Please verify your email address for Science Xpert.AI by opening this link:\n"
        f"{verify_url}\n\n"
        f"This link expires in {settings.EMAIL_VERIFICATION_EXPIRE_HOURS} hours and can only be used once.\n"
    )
    return send_email(to_email, subject, body)


def send_password_reset_email(to_email: str, name: str, reset_url: str) -> Tuple[bool, str]:
    subject = "Password Reset Request — Science Xpert.AI"
    body = (
        f"Hello {name},\n\n"
        f"A password reset was requested for your Science Xpert.AI account.\n"
        f"Open the link below to set a new password:\n{reset_url}\n\n"
        f"This link expires in {settings.PASSWORD_RESET_EXPIRE_MINUTES} minutes and can only be used once.\n"
        f"If you did not request this, you can safely ignore this email.\n"
    )
    return send_email(to_email, subject, body)
