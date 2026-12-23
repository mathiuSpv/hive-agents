// El ícono de la app, dibujado en un canvas. Lo usan la ventana, la bandeja y el encabezado.

const ABEJA = [
  '................................................',
  '................KK.............KK...............',
  '..................K.....K.....K.................',
  '...................KK..KYK..KK..................',
  '..........O........KKK.KYK.KKK.......O..........',
  '......OOOOWOOOO.....KYKYwYKYK....OOOOWOOOO......',
  '......OWWWWWWWWOO...KYwYYYwYK..OOWWWWWWWWO......',
  '.....OWWWWWWWWWWWOO.KYYYYYYYKOOWWWWWWWWWWWO.....',
  '.....OWWWWWWWWWWWWKKKKKKKKKKKKKWWWWWWWWWWWO.....',
  '.....OWWWWWWWWWWWKEKKKCCCCCKEKKKWWWWWWWWWWO.....',
  '.....OWWWWOOWWWWWKKKKKCCCCCKKKKKWWWWOOWWWWO.....',
  '.....OOWWWWWOOWWWKKKKKCCCCCKKKKKWWOOWWWWWOO.....',
  '......OWWWWWWOOOWKKKKKCCCCCKKKKKOOOWWWWWWO......',
  '.......OOWWWWWWOOWKKKCCCCCCCKKKOOWWWWWWOO.......',
  '........OWWWWWWWWOOKCCCCCCCCCKOWWWWWWWWO........',
  '........OOOWWWWWWWWOKKKKKKKKKWWWWWWWWOOO........',
  '..........OOWKWWWWWKRRKKKKKRRKWWWWKWOO..........',
  '............OOKKWWKRRRRRFRRRRRKWKKOO............',
  '................KKRRFRRRRRRRFRRK................',
  '.................KRRRRRRRRRRRRRK................',
  '.................KRRRRRRRRRRRRRK................',
  '...............OOKRRRRRRRRRRRRRKO...............',
  '............OOOWKKRRRRFRRRFRRRRKWOOO............',
  '..........OOKKKKWWKRRRRRRRRRRRKWKKKKOO..........',
  '.........OWWWWWWWWKKRRRRRRRRRKKWWWWWWWO.........',
  '.........WWWWWWWWKKKKKRRRRRKKKKKWWWWWWW.........',
  '........OWWWWWWWKCCCCCKKKKKCCCCCKWWWWWWO........',
  '.......OWWWWWWWWKCCCCCCCKCCCCCCCKWWWWWWWO.......',
  '.......OWWWWWWWKCCCCCCCCKCCCCCCCCKWWWWWWO.......',
  '........OWWWWWKKCCCCKKKKKKKKKCCCCKWWWWWO........',
  '.........OOOWKKFCCCKbbbbbbbbbKCCCFKWOOO.........',
  '..............KFCCKKbbBBbBBbbKKCCFK.............',
  '..............KFCCKKbbBBbBBbbKKCCFK.............',
  '..............KFCCCKbbKbbbKbbKCCCFK.............',
  '..............KFCCCKbbbKKKbbbKCCCFK.............',
  '..............KFCCCCKKKKKKKKKCCCCFK.............',
  '..............KFCCCCCCCCCCCCCCCCCFK.............',
  '..............KKKKKKKKKKKKKKKKKKKKK.............',
  '...............KKKKKKKKKKKKKKKKKKK..............',
  '...............KCCCCCCCCCCCCCCCCCK..............',
  '................KCCCCCCCCCCCCCCCK...............',
  '................KCCCCCCCCCCCCCCCK...............',
  '.................KKKKKKKKKKKKKKK................',
  '..................KKKKKKKKKKKKK.................',
  '....................KKKKKKKKK...................',
  '......................KKKKK.....................',
  '........................K.......................',
  '........................K.......................'
];
const ABEJA_C: Record<string, string> = {
  K: '#1a1208',
  Y: '#ffd640',
  O: '#8cbeee',
  W: '#dcf0ff',
  w: '#e8251a',
  E: '#ffffff',
  C: '#f5b81c',
  R: '#965c14',
  F: '#d2840c',
  b: '#d6dee4',
  B: '#29b6f6'
};
export function icono(n: number) {
  const N = ABEJA.length,
    b = document.createElement('canvas');
  b.width = b.height = N;
  const h = b.getContext('2d')!;
  ABEJA.forEach((r, y) =>
    [...r].forEach((k, x) => {
      const color = ABEJA_C[k];
      if (color) {
        h.fillStyle = color;
        h.fillRect(x, y, 1, 1);
      }
    })
  );
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = n < N;
  if (n < N) g.imageSmoothingQuality = 'high';
  g.drawImage(b, 0, 0, n, n);
  return c.toDataURL('image/png');
}
