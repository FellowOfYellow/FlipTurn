import { useRef, useState } from 'react'
import { Button, Sheet } from '../../components/ui'
import { useData } from '../../data/DataProvider'
import { applyWorkoutImport, readWorkoutWorkbook, type WorkoutImport } from '../../data/workoutImport'
import { readWorkbook } from '../../lib/xlsxGrid'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// Pick a spreadsheet laid out as Date | Workout | Type | Set, see what will
// come in, then import it into the team's workouts and saved pieces.
export default function ImportWorkouts({ onClose }: { onClose: () => void }) {
  const { data, update } = useData()
  const input = useRef<HTMLInputElement>(null)
  const [plan, setPlan] = useState<WorkoutImport | null>(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const choose = async (file: File) => {
    setError(null)
    setPlan(null)
    try {
      if (!file.name.toLowerCase().endsWith('.xlsx')) throw new Error('Choose an Excel file (.xlsx). In Google Sheets, use File → Download → Microsoft Excel.')
      const result = readWorkoutWorkbook(readWorkbook(new Uint8Array(await file.arrayBuffer())), data)
      if (result.workouts.length === 0 && result.newPieces === 0) {
        throw new Error(result.existing ? 'Everything in that file is already in FlipTurn.' : 'No sets were found in that file.')
      }
      setFileName(file.name)
      setPlan(result)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const lines = plan
    ? [
        plan.workouts.length > 0 && plural(plan.workouts.length, 'workout'),
        plan.newPieces > 0 && `${plural(plan.newPieces, 'new saved piece')} (warm ups, sets and cool downs)`,
        plan.reusedPieces > 0 && `${plural(plan.reusedPieces, 'piece')} you already have, reused instead of copied`,
        plan.existing > 0 && `${plural(plan.existing, 'workout')} already in FlipTurn, left as they are`,
      ].filter(Boolean)
    : []

  return (
    <Sheet
      title="Import workouts"
      onClose={onClose}
      footer={
        done ? (
          <Button className="flex-1" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="secondary" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <Button
              className="flex-1"
              disabled={!plan}
              onClick={() => {
                update(applyWorkoutImport(plan!))
                setDone(true)
              }}
            >
              Import
            </Button>
          </>
        )
      }
    >
      {done ? (
        <p className="text-sm text-slate-700">Imported. The workouts are listed here and every piece is in Saved pieces. It will sync to Google Drive.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Choose an Excel file with the columns Date, Workout, Type and Set, one row per piece. Type is Warm up, Set or Cool down (Dryland or Weights also works, and counts as a set tagged Weights). Rows with the same date and workout name become one workout. Importing the same file again won’t make copies.
          </p>
          <input
            ref={input}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void choose(file)
            }}
          />
          <Button variant="secondary" onClick={() => input.current?.click()}>
            {plan ? 'Choose a different file' : 'Choose file'}
          </Button>
          {error && <p className="text-sm text-red-700">{error}</p>}
          {plan && (
            <div className="space-y-2">
              <h3 className="font-semibold">Found in {fileName}</h3>
              <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                {lines.map((line) => (
                  <li key={String(line)}>{line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Sheet>
  )
}
