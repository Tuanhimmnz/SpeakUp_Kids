export class RequestScope {
  private generation = 0;
  private active = true;

  capture() {
    const generation = this.generation;
    return () => this.active && generation === this.generation;
  }

  invalidate() { this.generation++; }
  suspend() { this.active = false; this.invalidate(); }
  resume() {
    if (!this.active) {
      this.active = true;
      this.invalidate();
    }
  }
}
