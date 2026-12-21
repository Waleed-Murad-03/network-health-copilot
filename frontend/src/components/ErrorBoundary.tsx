import { Component, type ReactNode } from "react";

/** If a heavy widget (map, 3D card) crashes or WebGL is missing, show a calm message instead of a blank page. */
export default class ErrorBoundary extends Component<{ name: string; children: ReactNode; className?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn(`${this.props.name} failed to render`, e); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="status" className={`glass grid place-items-center p-6 text-center text-sm text-mist/70 ${this.props.className ?? "min-h-[200px]"}`}>
        <div>
          <p className="text-white">{this.props.name} is not available on this device.</p>
          <p className="mt-1 text-xs">The rest of the dashboard keeps working. This view needs WebGL.</p>
          <button onClick={() => this.setState({ failed: false })} className="mt-3 rounded-lg border border-green/60 px-3 py-1.5 text-xs text-green">Try again</button>
        </div>
      </div>
    );
  }
}
