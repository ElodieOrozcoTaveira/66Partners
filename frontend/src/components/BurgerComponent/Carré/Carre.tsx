import { MoveRight } from 'lucide-react';
import './Carre.scss';

interface CarreProps {
    onOpenRegister: () => void;
}

export default function Carre({ onOpenRegister }: CarreProps) {
    return (
        <div className="container-carre">
            <h3 className="container-carre__h3">Rejoins la communauté !</h3>
            <p className="container-carre__p">Partage tes aventures, découvre de nouvelles activités et rencontre des passionnés.</p>
            <button type="button" className="container-carre__h4" onClick={onOpenRegister}>
                S'inscrire gratuitement <MoveRight size={14} />
            </button>
        </div>
    );
}
