import { useEffect, useState } from "react"
const SPEED = 0.6
const SAND = "#E8DDBB", CARD = "#F6F0DE", NAVY = "#1B2A4A", OR = "#FF9022"

export default function Landing({ onChoose }) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const [scene, setScene] = useState(reduce ? 3 : 1)

  useEffect(() => {
    if (scene === 3) return
    const t = setTimeout(() => setScene(scene + 1), scene === 1 ? 4200 : 5200)
    return () => clearTimeout(t)
  }, [scene])

  return (
    <div className="stage">
      {scene < 3 && <button className="skip" onClick={() => setScene(3)}>Skip ›</button>}
      {scene === 1 && <Bank />}
      {scene === 2 && <Inside />}
      {scene === 3 && <Choose onChoose={onChoose} replay={() => setScene(1)} />}
    </div>
  )
}

function Person({ x, skin, body, outline }) {
  return (
    <g>
      <circle cx={x} cy="372" r="13" fill={skin} />
      <rect x={x - 18} y="387" width="36" height="53" rx="14" fill={body} stroke={outline ? NAVY : "none"} strokeWidth="2" />
    </g>
  )
}

function Bank() {
  return (
    <svg viewBox="0 0 960 540" role="img" aria-label="A bank whose doors slide open">
      <defs><clipPath id="sunclip"><circle cx="740" cy="250" r="130" /></clipPath></defs>
      <rect width="960" height="540" fill={SAND} />
      <g className="sun">
        <circle cx="740" cy="250" r="130" fill={OR} />
        <g clipPath="url(#sunclip)" fill={SAND}>
          {[[288, 7], [318, 9], [348, 11], [378, 12]].map(([y, h]) => <rect key={y} x="600" y={y} width="280" height={h} />)}
        </g>
      </g>
      <rect y="430" width="960" height="110" fill={NAVY} />
      <path d="M0 466 Q120 448 240 466 T480 466 T720 466 T960 466" fill="none" stroke={SAND} strokeOpacity=".5" strokeWidth="2" strokeDasharray="8 8" />
      <polygon points="80,262 290,222 500,262" fill={NAVY} />
      <rect x="232" y="234" width="116" height="22" rx="4" fill={OR} />
      <text x="290" y="250" textAnchor="middle" fontSize="12" fontWeight="600" letterSpacing="3" fill={NAVY}>FINLEDGER</text>
      <rect x="80" y="262" width="420" height="14" fill={NAVY} />
      <rect x="90" y="276" width="400" height="154" fill={NAVY} />
      {[110, 170, 384, 444].map((x) => <rect key={x} x={x} y="276" width="26" height="154" fill={CARD} />)}
      <rect x="230" y="310" width="120" height="120" fill={OR} />
      <rect className="dl" x="230" y="310" width="60" height="120" fill="#2B3E66" />
      <rect className="dr" x="290" y="310" width="60" height="120" fill="#2B3E66" />
      <polygon className="beam" points="230,430 350,430 410,470 170,470" fill={OR} opacity=".55" />
      <rect x="70" y="430" width="440" height="6" fill="#CFC29A" />
      <Person x={620} skin="#C68E64" body={NAVY} />
      <Person x={860} skin="#8D5A3B" body={CARD} outline />
      <text className="hd rise" x="48" y="100" fontSize="52" fill={NAVY} style={{ animationDelay: ".4s" }}>Money that moves</text>
      <text className="hd rise" x="48" y="156" fontSize="52" fill={NAVY} style={{ animationDelay: ".6s" }}>correctly.</text>
      <rect className="rise" x="48" y="168" width="200" height="8" fill={OR} style={{ animationDelay: ".8s" }} />
      <text className="rise" x="48" y="198" fontSize="16" fill="#55607A" style={{ animationDelay: "1s" }}>A ledger-based bank, built to be tested.</text>
    </svg>
  )
}

function Phone({ x, name, before, after, note, noteColor }) {
  return (
    <g>
      <rect x={x} y="100" width="190" height="140" rx="18" fill={CARD} stroke="#CFC29A" strokeWidth="2" />
      <text x={x + 20} y="132" fontSize="15" fontWeight="600" fill={NAVY}>{name}</text>
      <text x={x + 20} y="152" fontSize="12" fill="#55607A">Balance</text>
      <text className="fo mono" x={x + 20} y="184" fontSize="26" fill={NAVY}>{before}</text>
      <text className="fi mono" x={x + 20} y="184" fontSize="26" fill={NAVY}>{after}</text>
      <text className="fi" x={x + 20} y="214" fontSize="14" fill={noteColor}>{note}</text>
    </g>
  )
}

function Inside() {
  return (
    <svg viewBox="0 0 960 540" role="img" aria-label="Alice sends 250 rupees to Bob and both balances update">
      <rect width="960" height="540" fill={SAND} />
      <rect y="380" width="960" height="160" fill="#D9CCA2" />
      <rect x="400" y="40" width="160" height="38" rx="6" fill={NAVY} />
      <text x="480" y="65" textAnchor="middle" fontSize="15" fontWeight="600" letterSpacing="3" fill={SAND}>FINLEDGER</text>
      <Phone x={110} name="Alice" before="₹990.00" after="₹740.00" note="Sent −₹250.00" noteColor="#B3261E" />
      <Phone x={660} name="Bob" before="₹10.00" after="₹260.00" note="Received +₹250.00" noteColor="#166B42" />
      <rect x="215" y="300" width="70" height="140" rx="30" fill={NAVY} />
      <circle cx="250" cy="272" r="28" fill="#C68E64" />
      <path d="M222 270a28 26 0 0 1 56 0 28 20 0 0 0-56 0z" fill={NAVY} />
      <rect x="675" y="300" width="70" height="140" rx="30" fill={OR} />
      <circle cx="710" cy="272" r="28" fill="#8D5A3B" />
      <path d="M682 270a28 26 0 0 1 56 0 28 20 0 0 0-56 0z" fill={NAVY} />
      <path d="M330 330 Q480 190 630 330" fill="none" stroke={NAVY} strokeWidth="3" strokeDasharray="7 7" />
      <g>
        <animateMotion dur="2s" begin="0.5s" fill="freeze" path="M330 330 Q480 190 630 330" />
        <animate attributeName="opacity" begin="2.4s" dur="0.3s" values="1;0" fill="freeze" />
        <circle r="26" fill={OR} stroke={NAVY} strokeWidth="2" />
        <text y="6" textAnchor="middle" fontSize="15" fontWeight="600" fill={NAVY}>₹250</text>
      </g>
    </svg>
  )
}

function Choose({ onChoose, replay }) {
  const cards = [
    ["→", "Log in", "Open your accounts and history.", "Log in", () => onChoose("login")],
    ["+", "Create an account", "Takes a minute. You start with ₹0.", "Register", () => onChoose("register")],
    ["↺", "See the story again", "Watch Alice send money to Bob.", "Replay", replay],
  ]
  return (
    <div className="choose">
      <h1 className="hd big">Welcome in.</h1>
      <p className="muted">What would you like to do?</p>
      <div className="cards">
        {cards.map(([ic, t, d, b, fn], i) => (
          <div key={t} className={"cd rise" + (i === 2 ? " hi" : "")} style={{ animationDelay: `${i * 0.12}s` }}>
            <div className="ic" aria-hidden="true">{ic}</div>
            <h2>{t}</h2>
            <p>{d}</p>
            <button onClick={fn}>{b}</button>
          </div>
        ))}
      </div>
    </div>
  )
}
