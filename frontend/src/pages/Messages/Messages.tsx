import { useState } from "react";
import Recherche from "../../components/SportsComponents/Recherche/Recheche";
import ListingMessages from "./ListingMessages/ListingMessages";
import { useTranslation } from "react-i18next";
import "./Messages.scss";

export default function Messages() {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");

  return (
    <div className="messages-page">
      <div className="messages-page__body">
        <h1 className="messages-page__title">{t("Messages")}</h1>
        <Recherche
          value={search}
          onChange={setSearch}
          placeholder={t("Rechercher une activité...")}
        />
        <ListingMessages search={search} />
      </div>
    </div>
  );
}
