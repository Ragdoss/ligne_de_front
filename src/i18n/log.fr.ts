// Traduction des événements du moteur en lignes de journal (français).
import type { GameEvent, PlayerId, SlotRef } from '../engine/types';
import { CARD_TEXT_FR } from './cards.fr';

export const cardName = (id: string): string => CARD_TEXT_FR[id]?.name ?? id;
const srcName = (id: string): string => (id === 'handLimit' ? 'main pleine' : cardName(id));
const zoneFr = (r: SlotRef) => (r.zone === 'isole' ? 'isolé' : `${r.zone === 'avant' ? 'avant' : 'arrière'} ${r.idx + 1}`);

const REASONS: Record<string, string> = {
  lassitude: 'a atteint sa limite de lassitude',
  noRegiment: "n'a plus aucun régiment (isolé exclu) en fin de tour",
  emptyDeck: 'doit piocher mais sa pioche est vide',
  vitalDestroyed: 'a perdu son régiment vital',
  titans: 'a perdu ses Titans',
  convoyArrived: 'n\'a pas pu arrêter le convoi',
  survived: 'n\'a pas réussi à l\'emporter à temps',
};

const LASSITUDE_SOURCES: Record<string, string> = {
  destroyed: 'régiment détruit', moralCheck: 'comparaison de Moral', scenario: 'scénario',
};

export function formatEvent(e: GameEvent, names: Record<PlayerId, string> = { A: 'Joueur A', B: 'Joueur B' }): string | null {
  const n = (p: PlayerId) => names[p];
  switch (e.type) {
    case 'turnStart':
      return `Tour ${e.turn} : ${n(e.player)} — ressource ${e.resource}${e.leftover ? ` (dont ${e.leftover} reportée(s))` : ''}, ${e.blocked ? `main pleine : défausse ${e.blocked} carte(s) avant de piocher` : `pioche ${e.drawn.length ? e.drawn.map(cardName).join(', ') : 'aucune carte'}`}.`;
    case 'cardPlayed': return `${n(e.player)} joue ${cardName(e.cardId)} (coût ${e.cost}).`;
    case 'deployed': return `${cardName(e.cardId)} est déployé en ${zoneFr(e.slot)}.`;
    case 'leaderAttached': return `${cardName(e.leaderId)} prend la tête de ${cardName(e.cardId)}.`;
    case 'combatStart': return `— Combat de fin de tour (${n(e.player)}) —`;
    case 'attack':
      return `${cardName(e.attackerCard)} attaque ${cardName(e.targetCard)} : ${e.damage} dégâts (ATK ${e.atk} − ARM ${e.arm}), END ${e.end}, perd ${e.moralLoss} Moral (MOR ${e.mor}).`;
    case 'stunned': return `${cardName(e.cardId)} est sonné.`;
    case 'skipAttack': return e.reason === 'stunned' ? `${cardName(e.cardId)} est sonné : il n'attaque pas.` : e.reason === 'rooted' ? `${cardName(e.cardId)} est immobilisé par les racines : il n'attaque pas.` : e.reason === 'aurora' ? `${cardName(e.cardId)} est trop lent (Vent de l’aurore) : il n'attaque pas.` : `${cardName(e.cardId)} n'a plus d'ATK : il n'attaque pas.`;
    case 'destroyed': {
      const why = e.cause === 'moral' ? ' (déroute)' : e.cause === 'end' ? '' : e.cause === 'both' ? ' (Endurance et Moral à 0)' : '';
      return `${cardName(e.cardId)} (${n(e.player)}) est détruit${why}${e.lassitude ? ` — +${e.lassitude} lassitude` : ''}.`;
    }
    case 'heal': {
      const parts = [e.end ? `${e.end} END` : '', e.mor ? `${e.mor} Moral` : ''].filter(Boolean).join(' et ');
      return `${cardName(e.cardId)} regagne ${parts} (${cardName(e.source)}).`;
    }
    case 'moralLoss': return null; // trop verbeux : déjà couvert par la destruction de l'allié
    case 'lassitude':
      // Déjà annoncée par la ligne de destruction ou de comparaison de Moral.
      if (e.source === 'destroyed' || e.source === 'moralCheck') return null;
      return e.amount > 0
        ? `${n(e.player)} gagne ${e.amount} point(s) de lassitude (${LASSITUDE_SOURCES[e.source] ?? cardName(e.source)}) — total ${e.total}.`
        : `${n(e.player)} perd ${-e.amount} point(s) de lassitude — total ${e.total}.`;
    case 'levelUp': return `${n(e.player)} passe niveau ${e.level}.`;
    case 'reserveJoined': return `${n(e.player)} : ${e.count} carte(s) de niveau 4-5 rejoignent la pioche.`;
    case 'moralCheck':
      return e.loser
        ? `Moral total — ${n('A')} ${e.totals.A}, ${n('B')} ${e.totals.B} : ${n(e.loser)} gagne ${e.amount} point(s) de lassitude.`
        : `Moral total égal (${e.totals.A}) : aucune lassitude.`;
    case 'resource': if (e.amount < 0) return `${n(e.player)} perd ${-e.amount} ressource(s) (${e.source === 'penalty' ? 'pénalité' : cardName(e.source)}).`;
      return `${n(e.player)} gagne ${e.amount} ressource(s) (${e.source === 'paysans' ? 'Paysans' : e.source === 'generator' ? 'régiments générateurs' : e.source === 'scenario' ? 'scénario' : cardName(e.source)}).`;
    case 'draw': return e.source === 'turn' ? null : `${n(e.player)} pioche ${cardName(e.cardId)} (${srcName(e.source)}).`;
    case 'generated': return `${cardName(e.cardId)} est créé dans la main de ${n(e.player)} (${cardName(e.source)}).`;
    case 'returnedToHand': return `${cardName(e.cardId)} retourne dans la main de ${n(e.player)}.`;
    case 'moved': return `${cardName(e.cardId)} est déplacé de ${zoneFr(e.from)} vers ${zoneFr(e.to)}.`;
    case 'leaderDestroyed': return `${cardName(e.leaderId)}, à la tête de ${cardName(e.cardId)}, est éliminé.`;
    case 'left': return e.reason === 'titan' ? `${cardName(e.cardId)} est balayé par l’arrivée d’un Titan.` : `${cardName(e.cardId)} quitte le plateau (fin de durée de vie).`;
    case 'effect': {
      const special: Record<string, string> = {
        convoyHalt: 'Le convoi marque une halte : il n’avance pas ce tour-ci.',
        boardSplit: 'Le Titan de la Fracture se brise : le champ de bataille se scinde en deux terrains qui ne communiquent plus !',
        titanShard: `${cardName(e.cardId)} surgit des débris de la Fracture.`,
        convoyArrived: 'Le convoi quitte le terrain : il a traversé le col !',
        halteConvoi: `${n(e.player)} ordonne une halte au convoi et pioche une carte.`,
        choiceEmpty: `${cardName(e.cardId)} : rien à choisir, l’effet est sans conséquence.`,
        weather: e.data?.kind === 'tempete' ? 'Une tempête de sable se lève : seuls les Nomades y voient encore (Distance perdue, −20 INI).'
          : e.data?.kind === 'nuit' ? 'La nuit tombe : les Démons gagnent +10 ATK.'
          : e.data?.kind === 'jour' ? 'Le jour se lève : les Elfes gagnent +15 INI.' : 'La tempête retombe.',
        alarm: 'L’alarme est donnée ! Des renforts accourent.',
        liberated: `${cardName(e.cardId)} est libéré et rejoint ${n(e.player)} !`,
        hatch: `${cardName(e.cardId)} éclot !`,
        cheikh: `${cardName(e.cardId)} : la défausse adverse renforce son porteur (+5 ATK).`,
        tempeteSable: `${n(e.player)} soulève une tempête de sable : l’adversaire perd Distance et 20 INI ce tour-ci.`,
        purification: `${cardName(e.cardId)} purifie sa cible.`,
        noTarget: `${cardName(e.cardId)} : aucune cible, sans effet.`,
        controlTaken: `${cardName(e.cardId)} : ${n(e.player)} prend le contrôle de ${cardName(String(e.data?.target ?? ''))} jusqu’à la fin du tour.`,
        controlKept: `${cardName(e.cardId)} : ${cardName(String(e.data?.target ?? ''))} passe pour de bon du côté de ${n(e.player)}.`,
        controlReturned: `${cardName(e.cardId)} retourne auprès de ${n(e.player)}.`,
        controlUntilBroken: `${cardName(e.cardId)} : ${n(e.player)} prend le contrôle de ${cardName(String(e.data?.target ?? ''))} jusqu’à ce que son Moral se brise.`,
        controlMind: `${cardName(e.cardId)} : ${n(e.player)} prend le contrôle de ${cardName(String(e.data?.target ?? ''))} tant que le Modifieur reste en jeu.`,
        discordeHit: `${cardName(e.cardId)} frappe le Titan de la Discorde (${e.data?.n ?? 1}/${e.data?.of ?? 3})${Number(e.data?.n ?? 0) >= Number(e.data?.of ?? 3) ? ' : il va changer de camp !' : '.'}`,
        geolierCapture: `Le Geôlier capture ${cardName(e.cardId)}.`,
        geolierFreed: `${cardName(e.cardId)} est libéré : la carte revient dans la main de ${n(e.player)}.`,
        tributeEscaped: `Le Chariot du tribut a quitté le terrain : le Percepteur emporte son dû.`,
        famineFed: `La Famine se nourrit de ${e.data?.n ?? 1} régiment(s) défaussé(s) : elle grandit.`,
        refletCopy: `Titan du Reflet : une copie de ${cardName(e.cardId)} apparaît en face.`,
        voileMirage: `${cardName(e.cardId)} gagne Mirage ${e.data?.n ?? 1}.`,
        razzia: `Razzia : ${n(e.player)} fait défausser une carte de plus.`,
        oracle: `Oracle des épines : la prochaine Tactique de ${n(e.player)} ce tour-ci coûte ${e.data?.n ?? 1} de moins.`,
        growthLevel: `${cardName(e.cardId)} grandit : niveau ${e.data?.niveau ?? ''}.`,
        growthMinions: `${cardName(e.cardId)} a fini de grandir : il gagne Minions.`,
        pisteuse: `Pisteuse des dunes : la Proie est tombée, les régiments de ${n(e.player)} refont leur effet d’arrivée.`,
        controlDiscarded: `${cardName(e.cardId)} : aucune case libre, ${cardName(String(e.data?.target ?? ''))} part dans la défausse de son propriétaire.`,
        controlLost: `${cardName(e.cardId)} ne trouve pas de place pour revenir : il part en défausse.`,
        mirage: `Mirage : l’attaque de ${cardName(String(e.data?.attacker ?? ''))} contre ${cardName(e.cardId)} frappe le vide.`,
        mirageGained: `${cardName(e.cardId)} gagne Mirage 1.`,
        mirageOasis: `${cardName(e.cardId)} : un régiment gagne Mirage 1.`,
        lyraPing: `${cardName(e.cardId)} inflige ${e.data?.damage ?? 10} dégâts à ${cardName(String(e.data?.target ?? ''))}.`,
        growth: `${cardName(e.cardId)} grandit (Croissance).`,
        archidemon: `${cardName(e.cardId)} anéantit ${cardName(String(e.data?.target ?? ''))} à son arrivée.`,
        prey: `${cardName(e.cardId)} : ${cardName(String(e.data?.target ?? ''))} devient la Proie de ${n(e.player)}.`,
        preyDown: `La Proie de ${n(e.player)} (${cardName(String(e.data?.target ?? ''))}) est abattue.`,
        marqueChasseur: `${cardName(e.cardId)} : les tireurs de ${n(e.player)} visent la cible marquée ce tour-ci.`,
        visezFaibles: `${cardName(e.cardId)} : la première ligne de ${n(e.player)} attaque le soutien désigné ce tour-ci.`,
        racinesProtectrices: `${cardName(e.cardId)} : le régiment ciblé ne peut pas tomber jusqu’au prochain tour de ${n(e.player)}.`,
        racinesImmobilisantes: `${cardName(e.cardId)} : le régiment ciblé est immobilisé tant que ${n(e.player)} contrôle un Élémentaux.`,
        saved: `${cardName(e.cardId)} : ${cardName(String(e.data?.target ?? ''))} tient bon et n’est pas détruit.`,
        seigneureChasse: `Seigneure de la chasse : ${cardName(String(e.data?.target ?? ''))} brisé et détruit, 2 lassitude de plus pour son camp.`,
        debordement: `Débordement : ${cardName(String(e.data?.target ?? ''))} subit ${e.data?.damage ?? 0} dégâts.`,
        dryade: `Dryade corrompue : le soin est annulé et devient une baisse de lassitude.`,
        defeatLimit: `${cardName(e.cardId)} : la défaite par lassitude de ${n(e.player)} recule de ${e.data?.amount ?? 0} (à ${e.data?.limit ?? 0} points).`,
        capacochaTax: `Capacocha : ${e.data?.count ?? 0} régiment(s) de la main adverse demandent désormais un Sacrifice.`,
        pacteMineurCost: `Pacte mineur : ${cardName(String(e.data?.cardId ?? ''))} coûtera 1 de moins.`,
        voileOmbre: `${cardName(e.cardId)} : le régiment ciblé gagne Mirage ${e.data?.n ?? 1}.`,
        chantSeve: `${cardName(e.cardId)} : Tactique enchaînée, +10 ATK.`,
        augure: `${n(e.player)} remet en ordre le dessus de sa pioche.`,
        chuchoteurKeep: `${n(e.player)} garde la carte du dessus de sa pioche.`,
        marchandAmes: `${cardName(e.cardId)} retire ${cardName(String(e.data?.cardId ?? ''))} de la défausse adverse.`,
        terreBrulee: `${cardName(e.cardId)} : ${e.data?.count ?? 0} régiment(s) de la défausse alimentent l’usure, puis sont retirés de la partie.`,
        prime: `${cardName(e.cardId)} frappe le premier (Prime).`,
        holocaust: `${cardName(e.cardId)} passe sur le Démon invoqué (+5 ATK, +1 Moral ; passage n° ${e.data?.stacks ?? 1}).`,
        leaderMoved: `${cardName(String(e.data?.leaderId ?? ''))} passe de ${cardName(String(e.data?.from ?? ''))} à ${cardName(String(e.data?.to ?? ''))}.`,
        chapardeuse: `Chapardeuse : ${cardName(String(e.data?.cardId ?? ''))} coûte ${e.data?.tax ?? 0} de plus à l’adversaire.`,
        interrogatoire: `Interrogatoire : tous les exemplaires de ${cardName(String(e.data?.cardId ?? ''))} coûtent 2 de plus à l’adversaire.`,
        ranconnementRes: `${n(e.player)} perdra 2 ressources au début de son prochain tour.`,
        dresseuse: `Dresseuse de basilics : ${cardName(String(e.data?.cardId ?? ''))} rejoint la main.`,
        necropole: `Basilic de la nécropole : l’arrivée de ${cardName(String(e.data?.cardId ?? ''))} est rejouée.`,
        recyclage: `Recyclage des sables : ${e.data?.count ?? 0} carte(s) de la défausse reviennent dans la pioche.`,
        avantageDecisif: `Avantage décisif : 3 attaques avant l’adversaire feront piocher 2 cartes.`,
        avantageDecisifOk: `Avantage décisif : réussi, ${n(e.player)} pioche 2 cartes.`,
        ventAurore: `Vent de l’aurore : les régiments plus lents que le régiment ciblé n’attaqueront pas.`,
        coupAvance: `Coup d’avance : le régiment ciblé gagne Prime : +20 ATK ce tour-ci.`,
        forgeron: `Forgeron de campagne : ${cardName(String(e.data?.target ?? ''))} gagne +5 ARM permanent.`,
        formationGuard: `Formation en Carré : le régiment ciblé gagne +${e.data?.arm ?? 10} ARM avant la Tactique.`,
        rempartChair: `${cardName(e.cardId)} : +20 ARM jusqu’au prochain tour, et pas plus de 1 Moral perdu par tour sous les attaques (${e.data?.count ?? 0} régiment(s)).`,
      };
      return special[e.key] ?? `${cardName(e.cardId)} : effet appliqué.`;
    }
    case 'choice': return null;
    case 'discarded': return `${n(e.player)} défausse ${cardName(e.cardId)} (${srcName(e.source)}).`;
    case 'intercepted': return `Saboteur Nomade : ${cardName(e.cardId)}, piochée par ${n(e.player)}, part en défausse (le Saboteur perd ${e.moralLoss} Moral).`;
    case 'freeCopy': return `Archéotacticiens : ${n(e.player)} reçoit une copie gratuite de ${cardName(e.cardId)}.`;
    case 'sacrificed': return `${cardName(e.cardId)} est sacrifié pour invoquer ${cardName(e.forCard)}.`;
    case 'dialog': return e.lines.map(l => (l.who ? `${l.who} : « ${l.text} »` : l.text)).join(' ');
    case 'gameOver': return `Fin de partie : ${n(e.winner)} l'emporte — l'adversaire ${REASONS[e.reason] ?? e.reason}.`;
  }
}
