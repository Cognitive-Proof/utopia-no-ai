import Link from 'next/link'

const STEPS = [
  ['You declare', 'Sign in with Utopia ID, choose an image and state that no generative AI was used.'],
  ['We validate', 'The registry checks what the file says about itself, then backs your declaration with a credential.'],
  ['You sign', 'Scan a code with your wallet. The credential goes into the image, and you download it.'],
]

export default function Home() {
  return (
    <>
      <section className="hero">
        <h1>You made it without AI. We back you.</h1>
        <p className="lede">Most images don&apos;t say where they came from. Declare that yours was made without generative AI, and it carries your word and ours.</p>
        <Link href="/declare" className="button">
          Declare an image
        </Link>
      </section>
      <section className="steps">
        {STEPS.map(([title, text], i) => (
          <div className="card" key={title}>
            <span className="step-n">{i + 1}</span>
            <h3>{title}</h3>
            <p className="muted">{text}</p>
          </div>
        ))}
      </section>
      <section>
        <h2>What our backing means</h2>
        <p className="measure">
          We know who made the declaration, and we refuse images whose own data says AI was used. We don&apos;t analyse the picture, because nobody can
          reliably tell from the pixels alone. If a declaration turns out to be false, we revoke it, and anyone who checks the image sees that.
        </p>
      </section>
    </>
  )
}
