/** Profile: her login, language, and "delete my account and data". */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Button, Card, Notice, PageTitle } from "../components/ui";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { papers } from "../lib/papers";
import { useSession } from "../lib/session";

export function ProfilePage() {
  const { t, lang } = useI18n();
  const { me, changeLang, signOut } = useSession();
  const navigate = useNavigate();
  const [err, setErr] = useState(false);
  const [asking, setAsking] = useState(false);
  const remove = async () => {
    setAsking(false);
    try {
      await api.del("/api/me");
      if (me) papers.clear(me.founder.id);
      signOut();
      navigate("/login");
    } catch {
      setErr(true);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>{t("nav.profile")}</PageTitle>
      <Card title={t("profile.account")}>
        <dl className="flex flex-col gap-2">
          {me?.founder.name && (
            <div>
              <dt className="text-sm text-ink/70">{t("form.name")}</dt>
              <dd className="text-lg font-semibold">{me.founder.name}</dd>
            </div>
          )}
          <div>
            <dt className="text-sm text-ink/70">{t("profile.login")}</dt>
            <dd className="text-lg font-semibold">{me?.demo ? t("profile.demoLogin") : (me?.user.email ?? me?.user.phone)}</dd>
          </div>
        </dl>
        <Link
          to="/register?mode=form"
          className="mt-3 inline-flex min-h-12 items-center rounded-xl border-2 border-brand bg-white px-5 text-lg font-bold text-brand"
          data-testid="edit-business"
        >
          {t("profile.editBusiness")}
        </Link>
      </Card>
      <Card title={t("profile.language")}>
        <div className="grid grid-cols-2 gap-2">
          <Button variant={lang === "hi" ? "primary" : "secondary"} aria-pressed={lang === "hi"} onClick={() => changeLang("hi")} lang="hi">
            हिंदी
          </Button>
          <Button variant={lang === "en" ? "primary" : "secondary"} aria-pressed={lang === "en"} onClick={() => changeLang("en")} lang="en">
            English
          </Button>
        </div>
        <p className="mt-2 text-sm text-ink/70">{t("profile.languageNote")}</p>
      </Card>
      <Card title={t("profile.deleteTitle")}>
        <p className="mb-3">{t("profile.deleteText")}</p>
        <Button variant="danger" onClick={() => setAsking(true)}>
          {t("profile.deleteButton")}
        </Button>
        {err && <Notice kind="risk">{t("common.loadFailed")}</Notice>}
      </Card>
      <ConfirmDialog
        open={asking}
        text={t("profile.deleteConfirm")}
        yes={t("profile.deleteYes")}
        no={t("common.cancel")}
        danger
        onYes={() => void remove()}
        onNo={() => setAsking(false)}
      />
    </div>
  );
}
