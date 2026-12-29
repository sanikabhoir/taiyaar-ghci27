/** Register your business: by FORM or by CHAT. Both save the same profile; she can switch at any time. */
import { useSearchParams } from "react-router-dom";
import { PageTitle } from "../components/ui";
import { useI18n } from "../lib/i18n";
import { BusinessForm } from "./register/BusinessForm";
import { ChatRegister } from "./register/ChatRegister";

export function RegisterPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const mode = params.get("mode") === "chat" ? "chat" : params.get("mode") === "form" ? "form" : null;
  const choose = (m: "form" | "chat") => setParams({ mode: m });

  return (
    <div>
      <PageTitle sub={t("reg.sub")}>{t("reg.title")}</PageTitle>
      <div role="tablist" aria-label={t("reg.howLabel")} className="mb-4 grid grid-cols-2 gap-2">
        {(["form", "chat"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => choose(m)}
            className={`min-h-14 rounded-2xl px-3 text-lg font-bold ${mode === m ? "bg-brand text-white" : "border-2 border-brand bg-white text-brand"}`}
          >
            {m === "form" ? t("reg.byForm") : t("reg.byChat")}
          </button>
        ))}
      </div>
      {mode === null && <p className="text-lg">{t("reg.choose")}</p>}
      {mode === "form" && <BusinessForm />}
      {mode === "chat" && <ChatRegister />}
    </div>
  );
}
