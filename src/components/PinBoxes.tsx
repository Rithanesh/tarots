import { useEffect, useRef, useState } from 'react'

interface PinBoxesProps {
  value: string
  onChange: (value: string) => void
  onComplete?: (value: string) => void
  length?: number
  autoFocus?: boolean
  label?: string
  invalid?: boolean
}

/** 4-box OTP-style numeric PIN input with auto-advance, backspace, arrow navigation, paste support, and show/hide toggle. */
export function PinBoxes({ value, onChange, onComplete, length = 4, autoFocus = false, label = 'PIN', invalid = false }: PinBoxesProps) {
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const [reveal, setReveal] = useState(false)
  const digits = Array.from({ length }, (_, i) => value[i] ?? '')

  useEffect(() => {
    if (autoFocus) {
      const t = window.setTimeout(() => {
        // Don't yank focus back to digit 1 if the user (or fast typing) already moved into another PIN box.
        if (!refs.current.includes(document.activeElement as HTMLInputElement)) {
          refs.current[0]?.focus()
        }
      }, 30)
      return () => window.clearTimeout(t)
    }
  }, [autoFocus])

  const emit = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, length)
    onChange(clean)
    if (clean.length === length) onComplete?.(clean)
  }

  const handleChange = (idx: number, raw: string) => {
    const onlyDigits = raw.replace(/\D/g, '')
    if (!onlyDigits) {
      const arr = [...digits]
      arr[idx] = ''
      emit(arr.join(''))
      return
    }
    const arr = [...digits]
    // Handle multi-digit typing / paste inside a single box.
    for (let k = 0; k < onlyDigits.length && idx + k < length; k++) {
      arr[idx + k] = onlyDigits[k]
    }
    const joined = arr.join('')
    emit(joined)
    const nextIdx = Math.min(length - 1, idx + onlyDigits.length)
    if (idx + onlyDigits.length < length) refs.current[nextIdx]?.focus()
    else refs.current[length - 1]?.focus()
  }

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[idx]) {
        const arr = [...digits]
        arr[idx] = ''
        emit(arr.join(''))
      } else if (idx > 0) {
        const arr = [...digits]
        arr[idx - 1] = ''
        emit(arr.join(''))
        refs.current[idx - 1]?.focus()
      }
      e.preventDefault()
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      refs.current[idx - 1]?.focus()
      e.preventDefault()
    } else if (e.key === 'ArrowRight' && idx < length - 1) {
      refs.current[idx + 1]?.focus()
      e.preventDefault()
    }
  }

  const handlePaste = (idx: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '')
    if (!pasted) return
    e.preventDefault()
    handleChange(idx, pasted)
  }

  return (
    <div className="flex flex-col items-center">
      <div className="flex items-center justify-center gap-3" role="group" aria-label={label}>
        {digits.map((d, i) => (
          <input
            key={i}
            ref={(el) => { refs.current[i] = el }}
            type={reveal ? 'text' : 'password'}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={length}
            aria-label={`${label} digit ${i + 1}`}
            value={d}
            onChange={(e) => handleChange(i, e.target.value)}
            onKeyDown={(e) => handleKeyDown(i, e)}
            onPaste={(e) => handlePaste(i, e)}
            onFocus={(e) => e.currentTarget.select()}
            className={`w-14 h-16 rounded-2xl text-center text-2xl font-semibold bg-[var(--bg)] border-2 transition-all outline-none ${
              invalid
                ? 'border-[var(--danger)] shadow-[0_0_16px_rgba(255,138,138,0.28)]'
                : d
                  ? 'border-[var(--gold)] shadow-[0_0_16px_rgba(245,215,142,0.18)]'
                  : 'border-[var(--line)] focus:border-[var(--gold)] focus:shadow-[0_0_18px_rgba(245,215,142,0.28)]'
            }`}
          />
        ))}
      </div>
      <button
        type="button"
        className="muted text-xs mt-2.5 hover:text-[var(--gold)] transition-colors cursor-pointer"
        onClick={() => setReveal((r) => !r)}
      >
        {reveal ? 'Hide digits' : 'Show digits'}
      </button>
    </div>
  )
}
