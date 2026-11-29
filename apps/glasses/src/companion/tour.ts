// Guided tour: a scripted walk through the product on the live mirror, for judges and for the
// demo video. Each step drives the real controller (the same calls as gestures and voice), shows a
// caption, and moves on by itself; ‹ › and Pause take over at any time.
import type { Tab } from './companion'

export type TourStep = {
  text: string
  /** Side panel to show during the step. */
  tab?: Tab
  run?: () => void | Promise<void>
}

type Els = {
  box: HTMLElement
  step: HTMLElement
  text: HTMLElement
  bar: HTMLElement
  play: HTMLElement
  button: HTMLElement
}

export class Tour {
  private i = -1
  private timer?: ReturnType<typeof setTimeout>
  private playing = true

  constructor(
    private readonly els: Els,
    private readonly steps: TourStep[],
    private readonly showTab: (tab: Tab) => void,
    private readonly stepMs = 6_000,
  ) {
    els.box.addEventListener('click', e => {
      const what = (e.target as HTMLElement).closest<HTMLElement>('[data-tour]')?.dataset.tour
      if (what === 'next') this.go(this.i + 1)
      else if (what === 'prev') this.go(Math.max(0, this.i - 1))
      else if (what === 'play') this.setPlaying(!this.playing)
      else if (what === 'stop') this.stop()
    })
  }

  get running(): boolean {
    return this.i >= 0
  }

  start(): void {
    this.els.box.hidden = false
    this.els.button.textContent = '■ Stop tour'
    this.setPlaying(true)
    this.go(0)
  }

  stop(): void {
    clearTimeout(this.timer)
    this.i = -1
    this.els.box.hidden = true
    this.els.button.textContent = '▶ Guided tour'
  }

  toggle(): void {
    if (this.running) this.stop()
    else this.start()
  }

  private setPlaying(on: boolean): void {
    this.playing = on
    this.els.play.textContent = on ? 'Pause' : 'Play'
    clearTimeout(this.timer)
    if (on && this.running) this.schedule()
  }

  private schedule(): void {
    clearTimeout(this.timer)
    this.els.bar.style.transition = 'none'
    this.els.bar.style.width = '0%'
    // Next frame: animate the bar for the length of the step.
    requestAnimationFrame(() => {
      this.els.bar.style.transition = `width ${this.stepMs}ms linear`
      this.els.bar.style.width = '100%'
    })
    this.timer = setTimeout(() => this.go(this.i + 1), this.stepMs)
  }

  private go(i: number): void {
    if (i >= this.steps.length) return this.stop()
    this.i = i
    const step = this.steps[i]
    this.els.step.textContent = `Step ${i + 1} of ${this.steps.length}`
    this.els.text.textContent = step.text
    if (step.tab) this.showTab(step.tab)
    void Promise.resolve(step.run?.()).catch(() => {})
    if (this.playing) this.schedule()
  }
}
