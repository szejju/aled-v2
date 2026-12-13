// functions/src/views/schedule.ts
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db } from '../database/connection.js';
import { isDivisionZero } from '../league/divisionZero.js';
import { isPlayoffRecord, PLAYOFF_FINAL, PLAYOFF_SEMIFINAL, playoffRoundTitle, playoffStage } from '../league/playoff.js';
import { playerDirectory } from '../players/publicName.js';
import { isSingleWalkover, listedScore } from '../league/walkover.js';

export const getSchedule = onCall(async (request) => {
  const division = request.data?.division; // <--- Używamy request.data
  const group = request.data?.group || null;

  if (!division) {
    throw new HttpsError('invalid-argument', 'Musisz podać nazwę dywizji.');
  }
  if (isDivisionZero(division)) {
    throw new HttpsError('invalid-argument', 'Terminarz Dywizji 0 ma osobny odczyt.');
  }

  try {
    // 1. Pobieramy mecze i aktualne imiona z kart graczy
    const [scheduleSnap, playersSnap] = await Promise.all([
      db().ref('schedule').once('value'),
      db().ref('players').once('value'),
    ]);
    const rawSchedule = scheduleSnap.val() || {};
    const names = playerDirectory(playersSnap.val());

    const matches: any[] = Array.isArray(rawSchedule)
      ? rawSchedule
      : Object.keys(rawSchedule).map(id => ({ id, ...rawSchedule[id] }));

    const cleanTargetDiv = division.replace(/DYWIZJA/gi, '').trim().toUpperCase();
    // „BARAŻ” zwraca wszystkie pary. „BARAŻ O 1 DYWIZJĘ” zostaje przy tym celu.
    // Samo „1” nie może łapać barażu, bo nazwa „BARAŻ O 1 DYWIZJĘ” zawiera cyfrę.
    const barrageQuery = /BARA[ŻZ]/i.test(String(division));
    const allBarrages = /^BARA[ŻZ]E?$/i.test(cleanTargetDiv);

    // 2. Filtrujemy mecze dla wybranej dywizji / grupy / baraży
    const divMatches = matches.filter(m => {
      const playoff = isPlayoffRecord(m);
      if (allBarrages) return playoff;
      if (barrageQuery !== playoff) return false;
      const mDiv = m.div ? m.div.replace(/DYWIZJA/gi, '').trim().toUpperCase() : '';
      const divMatch = mDiv === cleanTargetDiv || (m.div && m.div.toUpperCase().includes(cleanTargetDiv));
      const groupMatch = !group || (m.group || '').toUpperCase() === group.toUpperCase();
      return divMatch && groupMatch;
    });

    // 3. Grupujemy mecze po kolejkach (round)
    const groupedByRound: Record<string, any[]> = {};

    divMatches.forEach(m => {
      const stage = playoffStage(m.round);
      const r = stage === 'semifinal' ? PLAYOFF_SEMIFINAL : stage === 'final' ? PLAYOFF_FINAL : (m.round || 1);
      if (!groupedByRound[r]) groupedByRound[r] = [];

      // Formatowanie daty propozycji, jeśli istnieje timestamp
      let formattedDate = m.proposedDate || m.date || null;
      let formattedTime = m.proposedTime || m.time || '--:--';

      if (m.proposedTimestamp) {
        const localD = new Date(m.proposedTimestamp);
        formattedDate = localD.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
        formattedTime = localD.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
      }

      // Wyznaczenie statusu meczu dla frontendu.
      // Walkover jednego gracza bez wyniku liczbowego dostaje shutout, żeby był w terminarzu.
      const scores = listedScore(m, 'league');
      const singleWalkover = isSingleWalkover(m);
      const hasScore = scores !== null && (
        (typeof m.score1 === 'number' && typeof m.score2 === 'number') || singleWalkover
      );
      let badgeState = 'upcoming'; // domyślnie do rozegrania

      if (hasScore) badgeState = 'finished';
      else if (m.status === 'accepted') badgeState = 'scheduled';
      else if (m.status === 'pending_exception') badgeState = 'exception';
      else if (m.status === 'proposed') badgeState = 'in_negotiation';

      const p1 = names.lookup(m.p1Id);
      const p2 = names.lookup(m.p2Id);

      groupedByRound[r].push({
        ...m,
        round: r,
        score1: hasScore && scores ? scores.score1 : m.score1,
        score2: hasScore && scores ? scores.score2 : m.score2,
        isWalkover: singleWalkover || m.isWalkover === true,
        p1FirstName: p1.firstName,
        p1LastName: p1.lastName,
        p2FirstName: p2.firstName,
        p2LastName: p2.lastName,
        displayDate: formattedDate,
        displayTime: formattedTime,
        badgeState,
        hasScore
      });
    });

    // 4. Kolejki numerowane, potem półfinał i finał, reszta tekstu na końcu.
    const roundRank = (roundKey: string): number => {
      const stage = playoffStage(roundKey);
      if (stage === 'semifinal') return 1_000_000;
      if (stage === 'final') return 1_000_001;
      const num = parseInt(roundKey, 10);
      if (!isNaN(num)) return num;
      return 2_000_000;
    };
    const sortedRounds = Object.keys(groupedByRound).sort((a, b) => {
      const rank = roundRank(a) - roundRank(b);
      if (rank !== 0) return rank;
      return a.localeCompare(b, 'pl');
    });

    // 5. Zwracamy pogrupowany terminarz
    const structuredSchedule = sortedRounds.map(roundKey => ({
      round: roundKey,
      roundTitle: playoffRoundTitle(roundKey) ?? (isNaN(parseInt(roundKey, 10)) ? roundKey : `Kolejka ${roundKey}`),
      matches: groupedByRound[roundKey]
    }));

    return {
      success: true,
      division,
      schedule: structuredSchedule
    };

  } catch (error: any) {
    console.error('Błąd podczas pobierania terminarza:', error);
    throw new HttpsError('internal', error.message);
  }
});