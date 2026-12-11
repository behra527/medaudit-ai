import { Component, type ReactNode } from "react";
import { AlertCircle, RotateCw } from "lucide-react";
/** Route-local rendering failures must not leave an empty application shell. */
export class PageBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <section className="surface-panel viewer-empty" role="alert">
          <AlertCircle size={28} />
          <h2>Unable to display this screen</h2>
          <p>
            Check your server records before retrying any previous action.
            Reload this screen or use navigation to continue.
          </p>
          <button
            className="df-button primary"
            onClick={() => this.setState({ failed: false })}
          >
            <RotateCw size={16} />
            Retry screen
          </button>
        </section>
      );
    return this.props.children;
  }
}
