"""Email: invitations, codes and news about an account.

Through any mail server (Gmail with an app password), or through Brevo over HTTPS where the hosting
company blocks mail ports, as Render does on its free plan. Without either, the app works without email.
"""
import json
import logging
import smtplib
import urllib.error
import urllib.request
from email.utils import parseaddr
from html import escape

from django.conf import settings
from django.core.cache import cache
from django.core.mail import EmailMultiAlternatives
from django.templatetags.static import static

log = logging.getLogger(__name__)

TEXT = {
    "en": {
        "invite": ("{company} invites you to Chalak", "Hello {name},", "{by} invites you to work with {company} in Chalak as {role}. Choose your password to start. The link works for {hours} hours and only once.", "Accept the invitation", "If you do not know {company}, ignore this email. Nothing happens without you."),
        "code": ("{code} is your Chalak code", "Your code", "Type this code in Chalak to confirm your email address. It works for 10 minutes.", "", "If you did not ask for it, ignore this email. Never give the code to anyone."),
        "reset": ("{code} is your code for a new password", "New password", "Type this code in Chalak to choose a new password for {name}. It works for 10 minutes.", "", "If you did not ask for it, ignore this email. Your password stays as it is. Never give the code to anyone."),
        "known": ("You already have a Chalak account", "Welcome back", "Someone tried to open a new account with this email address, but you already have one. Sign in, or use Forgot password.", "", "If that was not you, you need do nothing."),
        "password": ("Your Chalak password was changed", "Hello {name},", "Your password was changed just now, and every other device was signed out.", "", "If that was not you, use Forgot password at once and tell your office."),
        "moved": ("Your Chalak email was changed", "Hello {name},", "Your account no longer uses this email address.", "", "If that was not you, tell your office at once."),
        "verified": ("You are verified. Welcome to {company}", "You are verified, {name}", "{company} has confirmed who you are, and you can start work. Get the Chalak app with the button. On an Android phone it downloads: open the file and tap Install. On an iPhone or a computer it opens in the browser. Sign in with this email address and your password.", "Get the app", "For your safety, install the app only from this email or from your office. Nobody from Chalak asks for your password."),
        "papers": ("{company} needs your documents again", "Hello {name},", "{company} could not accept your documents: {reason}. Open Chalak, send them again, and the office will look at them.", "Send them again", "Questions? Write to or call your office in the app."),
        "test": ("Chalak can send email", "It works", "This is a test from your Chalak server.", "", ""),
        "driver": "a driver", "dispatcher": "a dispatcher",
    },
    "es": {
        "invite": ("{company} le invita a Chalak", "Hola {name}:", "{by} le invita a trabajar con {company} en Chalak como {role}. Elija su contraseña para empezar. El enlace sirve durante {hours} horas y una sola vez.", "Aceptar la invitación", "Si no conoce a {company}, ignore este correo. Nada pasa sin usted."),
        "code": ("{code} es su código de Chalak", "Su código", "Escriba este código en Chalak para confirmar su correo. Sirve por 10 minutos.", "", "Si no lo pidió, ignore este correo. No dé el código a nadie."),
        "reset": ("{code} es su código para una contraseña nueva", "Contraseña nueva", "Escriba este código en Chalak para elegir una contraseña nueva para {name}. Sirve por 10 minutos.", "", "Si no lo pidió, ignore este correo. Su contraseña no cambia. No dé el código a nadie."),
        "known": ("Usted ya tiene una cuenta de Chalak", "Hola de nuevo", "Alguien intentó abrir una cuenta nueva con este correo, pero usted ya tiene una. Entre, o use ¿Olvidó su contraseña?", "", "Si no fue usted, no tiene que hacer nada."),
        "password": ("Se cambió su contraseña de Chalak", "Hola {name}:", "Su contraseña se cambió hace un momento y se cerró la sesión en los demás dispositivos.", "", "Si no fue usted, use ¿Olvidó su contraseña? de inmediato y avise a su oficina."),
        "moved": ("Se cambió su correo de Chalak", "Hola {name}:", "Su cuenta ya no usa esta dirección de correo.", "", "Si no fue usted, avise a su oficina de inmediato."),
        "verified": ("Su identidad está verificada. Bienvenido a {company}", "Identidad verificada, {name}", "{company} confirmó quién es usted y ya puede empezar a trabajar. Obtenga la app de Chalak con el botón. En un teléfono Android se descarga: abra el archivo y toque Instalar. En un iPhone o una computadora se abre en el navegador. Entre con este correo y su contraseña.", "Obtener la app", "Por su seguridad, instale la app solo desde este correo o desde su oficina. Nadie de Chalak le pide su contraseña."),
        "papers": ("{company} necesita sus documentos otra vez", "Hola {name}:", "{company} no pudo aceptar sus documentos: {reason}. Abra Chalak, envíelos de nuevo y la oficina los revisará.", "Enviarlos de nuevo", "¿Preguntas? Escriba o llame a su oficina en la app."),
        "test": ("Chalak puede enviar correos", "Funciona", "Esta es una prueba de su servidor de Chalak.", "", ""),
        "driver": "conductor", "dispatcher": "encargado de despacho",
    },
    "ne": {
        "invite": ("{company} ले तपाईंलाई Chalak मा बोलाउँदै", "नमस्ते {name},", "{by} ले तपाईंलाई {company} मा {role}का रूपमा काम गर्न Chalak मा बोलाउनुभएको छ। सुरु गर्न पासवर्ड राख्नुहोस्। यो लिङ्क {hours} घण्टासम्म, एक पटक मात्र चल्छ।", "निमन्त्रणा स्वीकार गर्नुहोस्", "{company} लाई चिन्नुहुन्न भने यो इमेल छोडिदिनुहोस्।"),
        "code": ("तपाईंको Chalak कोड {code}", "तपाईंको कोड", "इमेल पुष्टि गर्न यो कोड Chalak मा लेख्नुहोस्। १० मिनेटसम्म चल्छ।", "", "तपाईंले नमागेको भए यो इमेल छोडिदिनुहोस्। कोड कसैलाई नदिनुहोस्।"),
        "reset": ("नयाँ पासवर्डको कोड {code}", "नयाँ पासवर्ड", "{name} को नयाँ पासवर्ड राख्न यो कोड Chalak मा लेख्नुहोस्। १० मिनेटसम्म चल्छ।", "", "तपाईंले नमागेको भए यो इमेल छोडिदिनुहोस्। पासवर्ड फेरिँदैन। कोड कसैलाई नदिनुहोस्।"),
        "known": ("तपाईंको Chalak खाता पहिले नै छ", "फेरि स्वागत छ", "यो इमेलबाट नयाँ खाता खोल्न खोजियो, तर तपाईंको खाता पहिले नै छ। साइन इन गर्नुहोस्, वा पासवर्ड बिर्सनुभयो प्रयोग गर्नुहोस्।", "", "तपाईं होइन भने केही गर्नु पर्दैन।"),
        "password": ("तपाईंको Chalak पासवर्ड फेरियो", "नमस्ते {name},", "तपाईंको पासवर्ड भर्खरै फेरियो, र अरू सबै यन्त्रबाट साइन आउट भयो।", "", "तपाईं होइन भने तुरुन्तै पासवर्ड बिर्सनुभयो प्रयोग गर्नुहोस् र कार्यालयलाई भन्नुहोस्।"),
        "moved": ("तपाईंको Chalak इमेल फेरियो", "नमस्ते {name},", "तपाईंको खाताले अब यो इमेल प्रयोग गर्दैन।", "", "तपाईं होइन भने तुरुन्तै कार्यालयलाई भन्नुहोस्।"),
        "verified": ("तपाईं प्रमाणित हुनुभयो। {company} मा स्वागत छ", "{name}, तपाईं प्रमाणित हुनुभयो", "{company} ले तपाईंको परिचय पुष्टि गर्‍यो, अब काम सुरु गर्न सक्नुहुन्छ। तलको बटनबाट Chalak एप लिनुहोस्। एन्ड्रोइड फोनमा डाउनलोड हुन्छ: फाइल खोलेर Install थिच्नुहोस्। आइफोन वा कम्प्युटरमा ब्राउजरमा खुल्छ। यही इमेल र आफ्नो पासवर्डले साइन इन गर्नुहोस्।", "एप लिनुहोस्", "सुरक्षाका लागि यो इमेल वा आफ्नो कार्यालयबाट मात्र एप राख्नुहोस्। Chalak बाट कसैले पासवर्ड माग्दैन।"),
        "papers": ("{company} लाई तपाईंका कागजात फेरि चाहियो", "नमस्ते {name},", "{company} ले तपाईंका कागजात स्वीकार गर्न सकेन: {reason}। Chalak खोलेर फेरि पठाउनुहोस्, कार्यालयले हेर्नेछ।", "फेरि पठाउनुहोस्", "प्रश्न छ? एपबाट कार्यालयलाई लेख्नुहोस् वा फोन गर्नुहोस्।"),
        "test": ("Chalak ले इमेल पठाउन सक्छ", "चल्यो", "यो तपाईंको Chalak सर्भरको परीक्षण हो।", "", ""),
        "driver": "चालक", "dispatcher": "डिस्प्याचर",
    },
}


def works():
    """Someone has proven an address with a code from here. Until then nobody is locked out by a key that may be wrong."""
    from .models import User

    if not ready():
        return False
    if not cache.get("mail-works"):
        if not User.objects.filter(email_verified=True).exists():
            return False
        cache.set("mail-works", 1, 3600)
    return True


def ready():
    return bool(settings.BREVO_API_KEY or (settings.EMAIL_HOST_USER and settings.EMAIL_HOST_PASSWORD))


def person(user, company=""):
    """Who the email is about: their photo, or the first letter as in the app."""
    return {"name": user.name, "line": company or (user.company.name if user.company else ""), "photo": f"/api/photo/{user.photo}/" if user.photo else ""}


TILES = ("#ddd4ff", "#c3f0d7", "#c9e3ff", "#ffe699", "#ffd2d9")


def page(language, subject, head, body, foot, code="", button="", link="", who=None):
    """The look of the app, in the old kind of HTML that every mail program understands."""
    e, base = escape, settings.PUBLIC_URL
    font = "font-family:Onest,'Segoe UI',Roboto,Helvetica,Arial,'Noto Sans Devanagari',sans-serif"
    top = (
        f'<img src="{e(base)}{static("core/mail/hero.jpg")}" width="560" alt="Chalak" style="display:block;width:100%;height:auto;border:0;{font};font-size:34px;font-weight:800;color:#ffffff">'
        if base else f'<p style="margin:0;padding:34px 32px;{font};font-size:34px;font-weight:800;color:#ffffff">Chalak<span style="color:#ff6a1f">.</span></p>'
    )
    rows = ""
    if who:
        name = e(who["name"])
        face = f'<img src="{e(base + who["photo"])}" width="52" height="52" alt="{name[:1]}" style="display:block;width:52px;height:52px;border-radius:26px;object-fit:cover;border:0">' if base and who["photo"] else (
            f'<div style="width:52px;height:52px;border-radius:26px;background:{TILES[sum(map(ord, who["name"])) % 5]};{font};font-size:22px;font-weight:700;line-height:52px;text-align:center;color:#14171a">{e(who["name"][:1].upper())}</div>')
        rows = (
            '<tr><td style="padding:24px 32px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f3f5;border-radius:24px"><tr>'
            f'<td width="52" style="padding:14px 0 14px 14px">{face}</td><td style="padding:14px;{font}"><div style="font-size:16px;font-weight:700;color:#14171a">{name}</div>'
            f'<div style="font-size:14px;color:#5c646c">{e(who["line"])}</div></td></tr></table></td></tr>'
        )
    act = ""
    if code:
        act = f'<tr><td style="padding:22px 32px 0"><div style="background:#14171a;border-radius:26px;padding:20px 8px;text-align:center;{font};font-size:38px;font-weight:800;letter-spacing:10px;color:#ffffff">{e(code)}</div></td></tr>'
    if link:
        act = (
            f'<tr><td style="padding:24px 32px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#ff6a1f" style="border-radius:30px"><a href="{e(link)}" style="display:block;padding:18px 20px;{font};font-size:17px;font-weight:700;color:#1b0e05;text-decoration:none">{e(button)}</a></td></tr></table>'
            f'<p style="margin:14px 0 0;{font};font-size:12px;line-height:1.5;color:#5c646c;word-break:break-all">{e(link)}</p></td></tr>'
        )
    return (
        f'<!doctype html><html lang="{e(language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light only"><title>{e(subject)}</title></head>'
        '<body style="margin:0;padding:0;background:#e9ebee"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e9ebee"><tr><td align="center" style="padding:28px 12px">'
        '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:32px;overflow:hidden">'
        f'<tr><td bgcolor="#14171a" style="background:#14171a;border-radius:32px 32px 0 0;overflow:hidden">{top}</td></tr>{rows}'
        f'<tr><td style="padding:26px 32px 0;{font}"><h1 style="margin:0 0 8px;font-size:25px;line-height:1.25;letter-spacing:-.4px;color:#14171a">{e(head)}</h1><p style="margin:0;font-size:16px;line-height:1.6;color:#14171a">{e(body)}</p></td></tr>{act}'
        f'<tr><td style="padding:22px 32px 32px;{font}"><p style="margin:0;padding-top:18px;border-top:1px solid #ecedef;font-size:13px;line-height:1.6;color:#5c646c">{e(foot)}</p></td></tr></table>'
        '</td></tr></table></body></html>'
    )


def _brevo(to, subject, text, html):
    name, address = parseaddr(settings.DEFAULT_FROM_EMAIL)
    wish = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email",
        json.dumps({"sender": {"name": name or "Chalak", "email": address}, "to": [{"email": to}], "subject": subject, "textContent": text, "htmlContent": html}).encode(),
        {"api-key": settings.BREVO_API_KEY, "Content-Type": "application/json", "Accept": "application/json"},
    )
    urllib.request.urlopen(wish, timeout=12).close()


def attempt(to, kind, language="en", link="", who=None, **words):
    """"sent" when the mail server took it, "later" when it is worth another try, or "never".

    Never raises, and never writes the address to the log.
    """
    text = TEXT.get(language, TEXT["en"])
    if "role" in words:
        words["role"] = text[words["role"]]
    words = {k: " ".join(str(v).split())[:120] for k, v in words.items()}  # nobody can add lines to a header
    subject, head, body, button, foot = (part.format(**words) for part in text[kind])
    code = words.get("code", "")
    plain = "\n\n".join(filter(None, [head, body, code, link, foot]))
    html = page(language, subject, head, body, foot, code, button, link, who)
    try:
        if settings.BREVO_API_KEY:
            _brevo(to, subject, plain, html)
        else:
            mail = EmailMultiAlternatives(subject, plain, settings.DEFAULT_FROM_EMAIL, [to])
            mail.attach_alternative(html, "text/html")
            mail.send()
        return "sent"
    except (OSError, smtplib.SMTPException, ValueError) as e:
        log.error("Email could not be sent: %s %s", type(e).__name__, getattr(e, "code", "") or getattr(e, "smtp_code", ""))
        # A refusal stays one: a wrong key, or an address that does not exist.
        code = getattr(e, "code", 0) if isinstance(e, urllib.error.HTTPError) else getattr(e, "smtp_code", 0)
        refused = isinstance(e, (ValueError, smtplib.SMTPRecipientsRefused)) or (isinstance(e, urllib.error.HTTPError) and 400 <= code < 500 and code != 429) or 500 <= code < 600 and isinstance(e, smtplib.SMTPResponseException)
        return "never" if refused else "later"


def send(*args, **words):
    """At once, while the caller waits. True when the mail server took it."""
    return attempt(*args, **words) == "sent"


def later(*args, mark=None, **words):
    """In the background, so nobody waits, and the time an answer takes tells nothing. Tried again if it fails."""
    from . import jobs, tasks

    jobs.run(tasks.send_mail, args, words, mark)
