#!/usr/bin/env python3
"""Draws the architecture sketches in docs/diagrams/*.svg (README, site, docs/ARCHITECTURE.md).

One small vocabulary so every sketch looks the same: boxes, notes, arrows, lanes.
Each box can carry the file that implements it, so a reader can go from the picture to the code.
Run: python3 scripts/diagrams.py
"""
from html import escape
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "docs" / "diagrams"
INK, MUTED, LINE, SOFT, G2 = "#0a0a0a", "#6e6e73", "#d2d2d7", "#f5f5f7", "#3cfa44"
SANS = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace"


class Sketch:
    def __init__(self, w, h, title, subtitle=""):
        self.w, self.h, self.parts = w, h, []
        self.text(32, 44, title, 22, INK, 700)
        if subtitle:
            self.text(32, 70, subtitle, 14, MUTED)

    def text(self, x, y, s, size=14, fill=INK, weight=400, anchor="start", font=SANS):
        self.parts.append(
            f'<text x="{x}" y="{y}" font-family="{font}" font-size="{size}" font-weight="{weight}" '
            f'fill="{fill}" text-anchor="{anchor}">{escape(s)}</text>'
        )

    def box(self, x, y, w, h, title, lines=(), code=None, kind="plain", step=None):
        fill, stroke, tcol, lcol = {
            "plain": ("#ffffff", INK, INK, MUTED),
            "soft": (SOFT, SOFT, INK, MUTED),
            "lens": ("#000000", "#000000", G2, "#9be89f"),
            "accent": ("#ffffff", "#1f8a2c", INK, MUTED),
            "drop": ("#ffffff", LINE, MUTED, MUTED),
        }[kind]
        dash = ' stroke-dasharray="5 4"' if kind == "drop" else ""
        self.parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14" fill="{fill}" stroke="{stroke}" stroke-width="1.5"{dash}/>'
        )
        ty = y + 26
        if step is not None:
            self.parts.append(f'<circle cx="{x + 22}" cy="{y + 21}" r="11" fill="{INK}"/>')
            self.text(x + 22, y + 25.5, str(step), 12, "#ffffff", 700, "middle")
            self.text(x + 40, ty, title, 15, tcol, 650)
        else:
            self.text(x + 16, ty, title, 15, tcol, 650)
        for i, line in enumerate(lines):
            self.text(x + 16, ty + 21 + i * 19, line, 13, lcol)
        if code:
            self.text(x + 16, y + h - 13, code, 11.5, "#86868b" if kind != "lens" else "#6fbf73", 400, font=MONO)

    def group(self, x, y, w, h, label, code=None):
        self.parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="20" fill="none" stroke="{LINE}" stroke-width="1.5" stroke-dasharray="6 5"/>'
        )
        self.parts.append(f'<rect x="{x + 18}" y="{y - 11}" width="{len(label) * 7.6 + 20}" height="22" rx="11" fill="#ffffff"/>')
        self.text(x + 28, y + 5, label, 13, MUTED, 600)
        if code:
            self.text(x + w - 18, y + 5, code, 11.5, "#86868b", 400, "end", MONO)

    def arrow(self, pts, label=None, at=0.5, color=INK, dashed=False, both=False, lx=0, ly=-8):
        d = "M" + " L".join(f"{px},{py}" for px, py in pts)
        dash = ' stroke-dasharray="6 5"' if dashed else ""
        start = ' marker-start="url(#a)"' if both else ""
        self.parts.append(
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.5"{dash} marker-end="url(#a)"{start}/>'
        )
        if label:
            (x1, y1), (x2, y2) = pts[0], pts[-1]
            if len(pts) > 2:
                (x1, y1), (x2, y2) = pts[len(pts) // 2 - 1], pts[len(pts) // 2]
            mx, my = x1 + (x2 - x1) * at + lx, y1 + (y2 - y1) * at + ly
            wpx = len(label) * 6.9 + 14
            self.parts.append(f'<rect x="{mx - wpx / 2}" y="{my - 13}" width="{wpx}" height="20" rx="10" fill="#ffffff"/>')
            self.text(mx, my + 1, label, 12, MUTED, 500, "middle")

    def note(self, x, y, s, fill=MUTED, size=12.5):
        self.text(x, y, s, size, fill)

    def svg(self):
        defs = (
            '<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" '
            f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{INK}"/></marker></defs>'
        )
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}" height="{self.h}">'
            f'<rect width="{self.w}" height="{self.h}" fill="#ffffff"/>{defs}{"".join(self.parts)}</svg>\n'
        )

    def save(self, name):
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / name).write_text(self.svg(), encoding="utf-8", newline="\n")
        print("wrote docs/diagrams/" + name)


# 1 · The system: what talks to what, and which file does it -------------------------------
s = Sketch(1280, 700, "System", "Glasses draw, the phone runs the app, one Worker holds every key and talks to the apps.")
s.box(32, 100, 220, 100, "Even G2 glasses", ["576 × 288 green display", "touchpads · R1 ring · mic"], kind="lens")
s.group(32, 290, 220, 290, "Phone · Even Realities app")
s.box(50, 316, 184, 118, "Glance Desk app", ["gestures → screens", "G2 layouts"], "core/controller.ts")
s.box(50, 448, 184, 116, "Phone page", ["mirror, gesture pad,", "tabs, guided tour"], "companion/")
s.arrow([(142, 200), (142, 316)], "BLE · Even Hub SDK", both=True, at=0.42)
s.arrow([(234, 372), (292, 372), (292, 160), (354, 160)], both=True)
s.parts.append('<text x="0" y="0" transform="translate(284 300) rotate(-90)" font-family="%s" font-size="12" fill="%s">HTTPS · app token · poll 4 s</text>' % (SANS, MUTED))

s.group(330, 100, 530, 580, "Cloudflare Worker", "apps/api/src")
s.box(354, 126, 482, 82, "Routes", ["/api/home · /api/command · /api/stt · /api/draft/confirm · /tg/webhook"], "index.ts")
s.box(354, 224, 232, 112, "Desk", ["brief · ask · digest · notes", "drafts → confirm · receipts"], "desk.ts", kind="accent")
s.box(604, 224, 232, 112, "Rules, no model", ["phrase parser · calendar math", "email triage · slides"], "domain/")
s.box(354, 352, 232, 112, "Assistant", ["engine switch · provenance", "fallback to rules"], "ai/")
s.box(604, 352, 232, 112, "Telegram", ["inbox: only watched chats", "bot: commands, buttons"], "telegram/")
s.box(354, 480, 232, 92, "Speech", ["PCM → WAV → text"], "stt/whisper.ts")
s.box(604, 480, 232, 92, "Storage", ["KV workspace · SQLite actions"], "store.ts · worker.ts")
s.note(354, 608, "Each app is a port with a live client and a demo one, so the same")
s.note(354, 628, "code runs on real accounts, in tests and in the browser demo.")
s.note(354, 656, "providers/ google · gmail · drive · notion · mock", "#86868b", 11.5)

svc = [
    (100, "Google Calendar", "agenda · busiest / free · move"),
    (176, "Gmail", "unread + triage · reply · archive"),
    (252, "Google Drive", "read-only answers"),
    (328, "Notion", "notes · Tasks database"),
    (404, "Claude · ChatGPT · OpenRouter", "Gemini, any model, free models"),
    (480, "Whisper (Groq)", "speech → text"),
    (590, "Telegram Bot API", "groups · channels · DMs · buttons"),
]
for y, t, sub in svc:
    s.box(960, y, 288, 62, t, [sub], kind="soft")
s.parts.append('<path d="M944,108 L936,108 L936,534 L944,534" fill="none" stroke="%s" stroke-width="1.5"/>' % INK)
s.arrow([(860, 321), (928, 321)], "calls", at=0.5)
s.arrow([(860, 621), (952, 621)], "webhook · replies", both=True, at=0.5, ly=-10)
s.save("system.svg")

# 2 · Voice → action ---------------------------------------------------------------------
s = Sketch(1240, 480, "Voice → action", "A short phrase becomes one screen. Rules decide what it means; a model only writes words.")
s.box(32, 100, 170, 104, "Hold", ["glasses mic, or the", "computer's mic"], "browser-mic.ts", kind="lens", step=1)
s.box(232, 100, 180, 104, "PCM 16 kHz", ["sent to the Worker", "POST /api/stt"], "api/client.ts", step=2)
s.box(442, 100, 190, 104, "Whisper", ["WAV → text", "demo: scripted phrase"], "stt/whisper.ts", step=3)
s.box(662, 100, 200, 104, "Parse", ["what kind of phrase?", "no model involved"], "domain/command.ts", kind="accent", step=4)
s.arrow([(202, 152), (232, 152)])
s.arrow([(412, 152), (442, 152)])
s.arrow([(632, 152), (662, 152)])
rows = [
    ("“which day is busiest?”", "Calendar math, counted", "domain/agenda.ts"),
    ("“note: Tom owns pricing”", "Line added to the meeting's notes", "desk.addNote"),
    ("“add task …” · “move …”", "Draft → YES / NO", "desk.command → draft"),
    ("“when is the launch?”", "Answer from Notion + Drive, sourced", "desk.ask"),
    ("“use Gemini”", "Assistant switched", "ai/engines.ts"),
]
for i, (say, does, code) in enumerate(rows):
    y = 248 + i * 42
    s.arrow([(762, 204), (762, y + 14), (784, y + 14)] if i == 0 else [(762, y - 28), (762, y + 14), (784, y + 14)])
    s.text(792, y + 19, say, 13.5, INK, 600)
    s.text(992, y + 19, does, 13, MUTED)
    s.text(792, y + 36, code, 11, "#86868b", font=MONO)
s.note(32, 268, "On a message or an email card, the phrase is the reply:", INK, 13.5)
s.note(32, 290, "“yes, 3pm works” → AI writes the reply → YES / NO", MUTED, 13)
s.note(32, 330, "Nothing heard → a clear “Nothing heard” screen, never black.", MUTED, 13)
s.note(32, 352, "Too short or silent in demo mode → the next scripted phrase.", MUTED, 13)
s.save("voice.svg")

# 3 · Write: draft → YES → receipt ----------------------------------------------------------
s = Sketch(1240, 556, "Review an outbound action", "Review the recipient and every page of the draft. Confirm submits its ID once.")
lanes = [(110, "Glasses"), (380, "Worker · desk.ts"), (650, "ActionBook · SQLite"), (900, "Gmail · Telegram · Calendar · Notion"), (1150, "Your bot chat")]
for x, name in lanes:
    s.parts.append(f'<line x1="{x}" y1="120" x2="{x}" y2="520" stroke="{LINE}" stroke-width="1.5" stroke-dasharray="4 5"/>')
    s.text(x, 108, name, 13.5, INK, 650, "middle")
steps = [
    (150, 110, 380, "① tap or hold on an email", "POST /api/mail/reply"),
    (195, 380, 650, "② Save draft and expiry", "desk.emailDraft · ActionBook"),
    (240, 380, 110, "③ the draft, word for word, YES / NO", "Draft { id, text, target }"),
    (300, 110, 380, "④ YES sends only the id", "POST /api/draft/confirm"),
    (345, 380, 650, "⑤ Atomically claim the stored draft", "desk.confirm"),
    (390, 380, 900, "⑥ the write: reply in the Gmail thread", "providers/gmail.ts"),
    (435, 380, 1150, "⑦ receipt", "notifyOwner"),
    (480, 380, 110, "⑧ “Email sent”", "ConfirmResponse"),
]
for y, x1, x2, label, code in steps:
    s.arrow([(x1, y), (x2 - 6 if x2 > x1 else x2 + 6, y)])
    mx = (x1 + x2) / 2
    s.text(mx, y - 9, label, 13, INK, 500, "middle")
    s.text(mx, y + 17, code, 11, "#86868b", 400, "middle", MONO)
s.note(32, 540, "Cancel or expiry closes the draft. Action Center keeps the outcome for 24 hours. Private notes and task checkboxes take effect immediately.", MUTED, 13)
s.save("write.svg")

# 4 · The assistant: provenance and fallback --------------------------------------------------
s = Sketch(1240, 410, "Every answer says where it came from", "The chosen model writes; if it cannot, the rules answer and the line says why. The glasses never stay blank.")
s.box(32, 110, 220, 96, "Brief · gist · digest", ["answer · reply draft"], kind="soft")
s.box(292, 110, 230, 96, "Chosen assistant", ["voice, /ai or a button"], "ai/engines.ts")
s.box(562, 110, 220, 96, "Timed call", ["track() wraps the model"], "ai/provenance.ts", kind="accent")
s.arrow([(252, 158), (292, 158)])
s.arrow([(522, 158), (562, 158)])
outs = [
    (100, "Model answers", "Claude · claude-haiku-4-5 · 0.8s", "ai/llm.ts"),
    (200, "Model fails (401, 402, 429, timeout)", "rules · Claude: HTTP 429", "ai/heuristic.ts"),
    (300, "No AI key at all", "rules · no AI key", "ai/heuristic.ts"),
]
for y, when, label, code in outs:
    s.arrow([(782, 158), (830, 158), (830, y + 36), (860, y + 36)])
    s.box(860, y, 348, 86, when, [], code)
    s.parts.append(f'<rect x="876" y="{y + 36}" width="{len(label) * 7.4 + 20}" height="22" rx="6" fill="#000"/>')
    s.text(886, y + 51, label, 12, G2, 500, font=MONO)
s.note(32, 262, "Never sent to a model:", INK, 13.5)
s.note(32, 284, "busiest day, free days and slots (domain/agenda.ts)", MUTED, 13)
s.note(32, 304, "email triage rules (domain/triage.ts) · what a phrase means (domain/command.ts)", MUTED, 13)
s.note(32, 344, "Free mode (AI_FREE=1): only OpenRouter's free router; paid models through OpenRouter are off.", MUTED, 13)
s.note(32, 364, "Untrusted text (chats, emails, notes) is fenced in the prompt; the model has no tools.", MUTED, 13)
s.save("ai.svg")

# 5 · Telegram in and out --------------------------------------------------------------------
s = Sketch(1240, 516, "Telegram, in and out", "One bot is both an inbox for the glasses and an assistant on the phone. You choose the chats.")
s.box(32, 120, 210, 112, "Telegram", ["groups · topics · channels", "Business DMs · your DM"], kind="soft")
s.box(282, 120, 210, 112, "Webhook", ["secret header checked", "each update once"], "index.ts · inbox.fresh", step=1)
s.box(532, 120, 220, 112, "Inbox", ["watched chat? keep 24 h", "voice note → text"], "telegram/inbox.ts", kind="accent", step=2)
s.box(532, 290, 220, 80, "Not watched", ["dropped on arrival"], kind="drop")
s.box(792, 120, 200, 112, "Glasses", ["poll /api/inbox", "message card"], kind="lens", step=3)
s.box(1032, 120, 176, 112, "Reply", ["AI draft → YES", "quotes the message"], "desk.replyDraft", step=4)
s.arrow([(242, 176), (282, 176)])
s.arrow([(492, 176), (532, 176)])
s.arrow([(642, 232), (642, 290)], "no")
s.arrow([(752, 176), (792, 176)], "yes")
s.arrow([(992, 176), (1032, 176)])
s.box(282, 410, 210, 86, "Your DM with the bot", ["/next /mail /notes /ai …"], kind="soft")
s.box(532, 410, 220, 86, "Bot", ["commands · buttons · files"], "telegram/bot.ts · extract.ts")
s.box(792, 410, 200, 86, "Desk", ["same drafts, same confirm"], "desk.ts")
s.arrow([(492, 453), (532, 453)])
s.arrow([(752, 453), (792, 453)])
s.note(1032, 256, "sent in the chat,", MUTED, 12.5)
s.note(1032, 274, "quoting the message", MUTED, 12.5)
s.arrow([(992, 470), (1040, 470)], None)
s.box(1040, 410, 168, 86, "Your bot chat", ["receipts, shared notes"], kind="soft")
s.note(32, 300, "/presentation → slides on the glasses", INK, 13)
s.note(32, 322, "“send notes to Northwind” → posted in the group", INK, 13)
s.note(32, 344, "a file (PDF, Word, …) → summary + FILE card", INK, 13)
s.note(32, 366, "/forget wipes every stored message", MUTED, 13)
s.save("telegram.svg")
