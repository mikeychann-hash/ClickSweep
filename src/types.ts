export type Rule = 'blocked'|'overflow'|'clipped'|'image'|'name'|'anchor'|'contrast'|'alt'
export type Bounds = {x:number; y:number; width:number; height:number}
export type Finding = {
  rule: Rule
  severity: 'error'|'warning'
  title: string
  detail: string
  selector: string
  blocker?: string
  diagnosis: string
  suggestion: string
  rect: Bounds
  blockerRect?: Bounds
}
