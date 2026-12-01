import { useId, useRef, useState, type FormEvent } from 'react'
import type { GodResult } from '../engine/godPowers'
import { frenchWords, normalizeWord, understandsWord, wordConceptLabels, wordConcepts, type LanguageCommand } from '../engine/language'
import type { Human, HumanLanguage, WordAssociation, WordConcept, World } from '../types/simulation'

export type Speak = (command: LanguageCommand) => Pick<GodResult, 'ok' | 'message'>
type Wordbook = World['wordbook']
type Prayer = NonNullable<HumanLanguage['prayer']>
const provenance = { invented: 'Inventé', heard: 'Entendu', taught: 'Enseigné' } as const
const time = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const frenchVocabulary = new Intl.ListFormat('fr-FR').format(wordConcepts.map(concept => frenchWords[concept]))

function ConceptSelect({ id, value, onChange, placeholder }: {
  id: string; value: WordConcept | ''; onChange(value: WordConcept): void; placeholder?: string
}) {
  return <select id={id} value={value} onChange={event => {
    const concept = wordConcepts.find(kind => kind === event.currentTarget.value)
    if (concept) onChange(concept)
  }}>
    {placeholder && <option value="" disabled>{placeholder}</option>}
    {wordConcepts.map(kind => <option value={kind} key={kind}>{wordConceptLabels[kind]}</option>)}
  </select>
}

function knownMeaning(entry: WordAssociation, wordbook: Wordbook) {
  return entry.playerWord || understandsWord({ wordbook }, entry.concept, entry.word)
}

function PrayerCard({ human, prayer, wordbook, at, onSpeak }: {
  human: Human; prayer: Prayer; wordbook: Wordbook; at: number; onSpeak: Speak
}) {
  const id = useId()
  const [reply, setReply] = useState('')
  const [notice, setNotice] = useState('')
  const understood = prayer.understood || understandsWord({ wordbook }, prayer.concept, prayer.word)
  const words = human.language?.words ?? []
  function answer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!reply) return
    setNotice(onSpeak({ power: 'answer_prayer', humanId: human.id, prayerAt: prayer.at, word: reply }).message)
  }
  return <>
    <blockquote lang="und">« {prayer.word} »</blockquote>
    <p>{understood ? `Sens reconnu · ${wordConceptLabels[prayer.concept]}` : 'Sens à découvrir'}
      {' · '}il y a {time.format(Math.max(0, at - prayer.at))} s simulées.</p>
    {prayer.reply ? <p>Votre réponse · « {prayer.reply} »</p> :
      words.length > 0 && <form onSubmit={answer} className="speech-form">
        <label htmlFor={id}>Répondre avec un mot de son vocabulaire</label>
        <select id={id} value={reply} onChange={event => { setReply(event.currentTarget.value); setNotice('') }}>
          <option value="" disabled>Choisir un mot</option>
          {words.map(entry =>
            <option key={entry.word} value={entry.word}>{entry.word}{knownMeaning(entry, wordbook) ? ` · ${wordConceptLabels[entry.concept]}` : ''}</option>)}
        </select>
        <button className="speech-action" disabled={!reply} type="submit">Répondre à la prière</button>
      </form>}
    <p className="speech-feedback" role="status">{notice}</p>
  </>
}

function Vocabulary({ human, wordbook, onSpeak, onJournal }: {
  human: Human; wordbook: Wordbook; onSpeak: Speak; onJournal(): void
}) {
  const id = useId()
  const [choice, setChoice] = useState('')
  const [guess, setGuess] = useState<WordConcept | ''>('')
  const [notice, setNotice] = useState('')
  const feedback = useRef<HTMLParagraphElement>(null)
  const words = human.language?.words ?? []
  function interpret(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!choice || !guess) return
    const result = onSpeak({ power: 'interpret_word', humanId: human.id, concept: guess, word: choice })
    if (result.ok) {
      setChoice('')
      feedback.current?.focus({ preventScroll: true })
    }
    setNotice(result.message)
  }
  return <section>
    <h3>Vocabulaire de {human.name}</h3>
    {words.length ? <>
      <ul className="speech-words">
        {words.map(entry => {
          const known = knownMeaning(entry, wordbook)
          return <li key={entry.word + '/' + entry.concept}>
            <div className="speech-word"><strong lang="und">{entry.word}</strong><small>{provenance[entry.source]}</small></div>
            <p>{known ? `Sens reconnu · ${wordConceptLabels[entry.concept]}` : 'Sens à découvrir'}</p>
            {!known && <button type="button" className="speech-link" aria-expanded={choice === entry.word} onClick={() => {
              setChoice(choice === entry.word ? '' : entry.word); setGuess(''); setNotice('')
            }} aria-label={`Proposer un sens pour ${entry.word}`}>Proposer un sens</button>}
            {!known && choice === entry.word && <form className="speech-form" onSubmit={interpret}>
              <label htmlFor={id}>Sens supposé de « {entry.word} »</label>
              <ConceptSelect id={id} value={guess} onChange={setGuess} placeholder="Choisir un sens" />
              <button type="submit" className="speech-action" disabled={!guess}>Vérifier mon hypothèse</button>
            </form>}
          </li>
        })}
      </ul>
      <p>Observe dans quelles circonstances {human.name} prononce ces mots.</p>
    </> : <p>Aucun mot observé pour le moment.</p>}
    <button type="button" className="speech-link" onClick={onJournal}>Lire le journal individuel</button>
    <p className="speech-feedback" role="status" tabIndex={-1} ref={feedback}>{notice}</p>
  </section>
}

function TeachWord({ human, onSpeak }: { human: Human; onSpeak: Speak }) {
  const id = useId()
  const [concept, setConcept] = useState<WordConcept>('water')
  const [personal, setPersonal] = useState(false)
  const [word, setWord] = useState('')
  const [notice, setNotice] = useState('')
  function teach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNotice(onSpeak({ power: 'teach_word', humanId: human.id, concept, ...(personal ? { word } : {}) }).message)
  }
  return <details className="speech-teach">
    <summary>Enseigner un mot</summary>
    <form className="speech-form" onSubmit={teach}>
      <label htmlFor={id}>Sens du mot à enseigner</label>
      <ConceptSelect id={id} value={concept} onChange={value => { setConcept(value); setNotice('') }} />
      <fieldset><legend>Forme à transmettre</legend>
        <label><input type="radio" name={id} checked={!personal} onChange={() => { setPersonal(false); setNotice('') }} />Français</label>
        <label><input type="radio" name={id} checked={personal} onChange={() => { setPersonal(true); setNotice('') }} />Mot personnel</label>
      </fieldset>
      {personal ? <>
        <label htmlFor={id + '-word'}>Votre mot</label>
        <input id={id + '-word'} type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} required
          aria-describedby={id + '-rule'} value={word} onChange={event => { setWord(event.currentTarget.value); setNotice('') }} />
        <p id={id + '-rule'}>Un seul mot, jusqu’à 20 caractères.</p>
        {word && !normalizeWord(word) && <p>Utilisez des lettres, avec éventuellement un tiret ou une apostrophe entre elles.</p>}
      </> : <p>Mot français · <strong>{frenchWords[concept]}</strong></p>}
      <button type="submit" className="speech-action" disabled={personal && !normalizeWord(word)}>Enseigner ce mot</button>
    </form>
    <div className="speech-french">
      <button type="button" className="speech-action" aria-describedby={id + '-french'} onClick={() => {
        setNotice(onSpeak({ power: 'teach_french', humanId: human.id }).message)
      }}>Enseigner les {wordConcepts.length} mots français</button>
      <p id={id + '-french'}>{frenchVocabulary}</p>
    </div>
    <p className="speech-feedback" role="status">{notice}</p>
  </details>
}

export function SpeechPanel({ human, wordbook, at, onSpeak, onJournal }: {
  human: Human; wordbook: Wordbook; at: number; onSpeak: Speak; onJournal(): void
}) {
  const prayer = human.language?.prayer
  return <div className="obs-speech">
    <section>
      <h3>Dernière prière</h3>
      {prayer ? <PrayerCard key={prayer.at} human={human} prayer={prayer} wordbook={wordbook} at={at} onSpeak={onSpeak} /> :
        <p>Aucune prière exprimée par {human.name}. Un croyant peut prier s’il connaît un mot pour exprimer un besoin pressant.</p>}
    </section>
    <TeachWord human={human} onSpeak={onSpeak} />
    <Vocabulary human={human} wordbook={wordbook} onSpeak={onSpeak} onJournal={onJournal} />
    <details>
      <summary>Mon lexique · {wordbook?.length ?? 0}</summary>
      {wordbook?.length ? <dl className="speech-dictionary">
        {wordbook.map(entry => <div key={entry.word + '/' + entry.concept}>
          <dt lang="und">{entry.word}</dt><dd>{wordConceptLabels[entry.concept]}</dd>
        </div>)}
      </dl> : <p>Les mots que vous enseignez ou déchiffrez sur l’archipel apparaîtront ici.</p>}
    </details>
  </div>
}
