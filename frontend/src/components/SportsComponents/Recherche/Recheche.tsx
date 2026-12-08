import { useTranslation } from "react-i18next";
import { Search } from 'lucide-react';
import './Recherche.scss';

interface RechercheProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export default function Recherche({
  value,
  onChange,
  placeholder,
}: RechercheProps) {
  const { t } = useTranslation();
  return (
    <div className="container-search">
      <Search className="container-search__icon" size={18} />
      <input
        type="search"
        className="container-search__input"
        placeholder={placeholder ?? t("Rechercher un sport...")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
