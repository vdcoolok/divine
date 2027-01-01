import { GlassButton, GlassCard } from "./liquid-glass";
import { fluidIcon } from "./FluidGlassIcons";

export type SignInBrowserChoice = {
  id: string;
  name: string;
  family: string;
  recommended: boolean;
};

export type FluidSignInWaitCardBridgeProps = {
  provider: "google" | "spotify" | "apple_music";
  reopening: boolean;
  error: string;
  choosing: boolean;
  browsers: SignInBrowserChoice[];
  warning: string;
  onReopen: () => void;
  onChoose: (browser: string | null) => void;
  onCancel: () => void;
};

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M21.6 12.23c0-.74-.07-1.45-.2-2.13H12v4.03h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.75 2.98-4.33 2.98-7.42Z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.7 0 4.97-.9 6.62-2.43l-3.24-2.5c-.9.6-2.05.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.06v2.58A10 10 0 0 0 12 22Z"
      />
      <path
        fill="#FBBC05"
        d="M6.41 13.91A6.02 6.02 0 0 1 6.1 12c0-.66.11-1.3.31-1.91V7.5H3.06A10 10 0 0 0 2 12c0 1.61.39 3.14 1.06 4.5l3.35-2.59Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.96c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.64 9.64 0 0 0 12 2 10 10 0 0 0 3.06 7.5l3.35 2.59C7.2 7.73 9.4 5.96 12 5.96Z"
      />
    </svg>
  );
}

export default function FluidSignInWaitCardBridge({
  provider,
  reopening,
  error,
  choosing,
  browsers,
  warning,
  onReopen,
  onChoose,
  onCancel,
}: FluidSignInWaitCardBridgeProps) {
  const providerLabel =
    provider === "spotify" ? "Spotify" : provider === "apple_music" ? "Apple Music" : "Google";
  if (choosing) {
    return (
      <GlassCard
        surface="liquid"
        tint={0.72}
        blur={18}
        className="signin-wait-card rounded-[32px]"
        aria-labelledby="signin-wait-title"
        aria-describedby="signin-wait-desc"
      >
        <div className="signin-wait-top">
          <span className={`signin-wait-provider ${provider}`} aria-hidden="true">
            {provider === "google"
              ? <GoogleMark />
              : fluidIcon(provider === "apple_music" ? "apple" : "spotify", 25, 2.1)}
          </span>
          <span className="signin-wait-kicker">Signing in to {providerLabel}</span>
        </div>
        <h2 className="signin-wait-title" id="signin-wait-title">
          Choose a browser
        </h2>
        <p className="signin-wait-desc" id="signin-wait-desc">
          {browsers.some((browser) => browser.family === "firefox")
            ? "Pick a Firefox-based browser to open your sign-in page."
            : "No Firefox-based browser was found. Pick a browser or use your default browser."}
        </p>
        {warning ? (
          <p className="signin-wait-note" role="note">
            {warning}
          </p>
        ) : null}
        <div className="signin-browser-list">
          {browsers.map((browser) => (
            <GlassButton
              key={browser.id}
              material="clear"
              onClick={() => onChoose(browser.id)}
              icon={fluidIcon("monitor", 16, 2)}
              iconPosition="start"
              className="signin-wait-btn signin-wait-btn-open"
            >
              {browser.name}
            </GlassButton>
          ))}
          <GlassButton
            material="clear"
            onClick={() => onChoose(null)}
            icon={fluidIcon("monitor", 16, 2)}
            iconPosition="start"
            className="signin-wait-btn"
          >
            Use default browser
          </GlassButton>
        </div>
        <div className="signin-wait-actions">
          <GlassButton material="clear" onClick={onCancel} className="signin-wait-btn signin-wait-btn-cancel">
            Cancel
          </GlassButton>
        </div>
      </GlassCard>
    );
  }
  return (
    <GlassCard
      surface="liquid"
      tint={0.72}
      blur={18}
      className="signin-wait-card rounded-[32px]"
      aria-labelledby="signin-wait-title"
      aria-describedby="signin-wait-desc"
    >
      <div className="signin-wait-top">
        <span className={`signin-wait-provider ${provider}`} aria-hidden="true">
          {provider === "google"
            ? <GoogleMark />
            : fluidIcon(provider === "apple_music" ? "apple" : "spotify", 25, 2.1)}
        </span>
        <span className="signin-wait-kicker">Signing in to {providerLabel}</span>
        <span className="signin-wait-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>

      <h2 className="signin-wait-title" id="signin-wait-title">
        {provider === "google"
          ? "Waiting for you to choose an account"
          : "Waiting for you to login.."}
      </h2>
      <p className="signin-wait-desc" id="signin-wait-desc">
        {provider === "google"
          ? "Pick the account you want in your browser. Divine will finish signing in as soon as you choose one."
          : "Check out the link we just opened on your browser!"}
      </p>

      <div className="signin-wait-progress" role="status" aria-live="polite">
        <span className="signin-wait-browser" aria-hidden="true">
          {fluidIcon("monitor", 15, 2)}
        </span>
        <span className="signin-wait-bar" aria-hidden="true">
          <i />
        </span>
        <span className="signin-wait-orb" aria-hidden="true">
          <img src="/cherub.png" alt="" draggable={false} />
        </span>
      </div>
      <p className="signin-wait-note">
        {provider === "google"
          ? "Nothing is selected until you choose an account in your browser."
          : `Finish signing in on ${providerLabel} and Divine will bring you right back.`}
      </p>

      {warning ? (
        <p className="signin-wait-note" role="note">
          {warning}
        </p>
      ) : null}

      {error ? (
        <p className="signin-wait-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="signin-wait-actions">
        <GlassButton
          material="clear"
          onClick={onReopen}
          disabled={reopening}
          icon={fluidIcon("monitor", 16, 2)}
          iconPosition="start"
          className="signin-wait-btn signin-wait-btn-open"
        >
          {reopening ? "Opening browser…" : "Open browser again"}
        </GlassButton>
        <GlassButton material="clear" onClick={onCancel} className="signin-wait-btn signin-wait-btn-cancel">
          Cancel
        </GlassButton>
      </div>
    </GlassCard>
  );
}
