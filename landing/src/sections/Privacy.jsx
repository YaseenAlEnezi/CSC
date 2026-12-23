import { Mark } from '../Mark.jsx'
import { useLang } from '../lang.js'

const Picture = () => (
  <svg className="pic" viewBox="0 0 1200 380" role="img" aria-label="Laptop, SSH, server" direction="ltr">
    <ellipse cx="230" cy="352" rx="235" ry="16" fill="#4fb795" />
    <ellipse cx="985" cy="352" rx="200" ry="16" fill="#4fb795" />
    <path
      d="M414 330C560 330 520 190 640 190S760 296 840 296"
      fill="none"
      stroke="#07251c"
      strokeWidth="22"
      strokeLinecap="round"
    />
    <path
      d="M414 330C560 330 520 190 640 190S760 296 840 296"
      fill="none"
      stroke="#e9fff7"
      strokeWidth="5"
      strokeDasharray="2 22"
      strokeLinecap="round"
    />
    <rect x="70" y="70" width="320" height="222" rx="20" fill="#07251c" />
    <rect x="84" y="84" width="292" height="194" rx="9" fill="#1b1730" />
    <path d="M84 93a9 9 0 0 1 9-9h150L130 278H93a9 9 0 0 1-9-9z" fill="#282244" />
    <Mark x="170" y="118" width="120" height="126" />
    <path d="M36 296h388l22 36a14 14 0 0 1-12 20H26a14 14 0 0 1-12-20z" fill="#123c2f" />
    <path d="M36 296h388l5 9H31z" fill="#2a6b56" />
    <path d="M180 296h100l-8 13h-84z" fill="#07251c" />
    <g>
      <rect x="840" y="36" width="290" height="316" rx="22" fill="#07251c" />
      <path d="M862 36h246a22 22 0 0 1 22 22v8H840v-8a22 22 0 0 1 22-22z" fill="#2a6b56" />
      <g fill="#1b1730">
        <rect x="860" y="84" width="250" height="72" rx="10" />
        <rect x="860" y="168" width="250" height="72" rx="10" />
        <rect x="860" y="252" width="250" height="72" rx="10" />
      </g>
      <g stroke="#4a4470" strokeWidth="7" strokeLinecap="round">
        <path d="M882 106v28M900 106v28M918 106v28M936 106v28M954 106v28M882 190v28M900 190v28M918 190v28M936 190v28M954 190v28M882 274v28M900 274v28M918 274v28M936 274v28M954 274v28" />
      </g>
      <g fill="#7fe0bf">
        <circle cx="1086" cy="120" r="9" />
        <circle cx="1086" cy="204" r="9" />
        <circle cx="1086" cy="288" r="9" />
      </g>
      <g fill="#bab3ff">
        <circle cx="1058" cy="120" r="9" />
        <circle cx="1058" cy="204" r="9" />
        <circle cx="1058" cy="288" r="9" />
      </g>
    </g>
    <g>
      <path d="M606 168v-34a34 34 0 0 1 68 0v34" fill="none" stroke="#07251c" strokeWidth="16" />
      <rect x="582" y="160" width="116" height="92" rx="20" fill="#07251c" />
      <path d="M582 180a20 20 0 0 1 20-20h50l-34 92h-16a20 20 0 0 1-20-20z" fill="#123c2f" />
      <text
        x="640"
        y="217"
        textAnchor="middle"
        fill="#e9fff7"
        fontFamily="IBM Plex Mono,monospace"
        fontWeight="500"
        fontSize="32"
      >
        SSH
      </text>
    </g>
  </svg>
)

export function Privacy() {
  const { L } = useLang()
  const facts = [
    [
      L('كلمات السر مشفّرة', 'Passwords are encrypted'),
      L(
        'بمخزن المفاتيح مال نظام جهازك. وعلى Linux بدون Keyring تبقى بس لحد ما تسد التطبيق.',
        "With your operating system's own key store. On Linux without a keyring, they are kept only until you close the app.",
      ),
    ],
    [
      L('ما ينصّب شي على السيرفر', 'Nothing to install on the server'),
      L(
        'يستخدم وصول SSH الموجود عندك. ماكو برنامج إضافي ولا بورت جديد تفتحه.',
        'CSC uses the SSH access you already have. No agent and no open port to add.',
      ),
    ],
    [
      L('يتأكد من هوية السيرفر', 'It checks who is answering'),
      L('يحفظ بصمة كل سيرفر وينبّهك إذا تغيّرت.', "It remembers each server's fingerprint and warns you if it changes."),
    ],
  ]
  return (
    <section className="band mint" id="privacy">
      <div className="wrap">
        <h2>{L('بياناتك تبقى على جهازك', 'Your data stays on your computer')}</h2>
        <p className="lead">
          {L(
            'ماكو حساب تسجّله وماكو كلاود بالنص. بس جهازك، واتصال SSH، وسيرفرك.',
            'There is no account and no cloud in the middle. Only your computer, an SSH connection, and your server.',
          )}
        </p>
        <Picture />
        <div className="facts">
          {facts.map(([title, text], index) => (
            <div key={index}>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
