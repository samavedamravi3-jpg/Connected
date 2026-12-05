/**
 * Cover photos for the town hubs, bundled with the app (no hotlinking). All from Wikimedia Commons under free
 * licenses; the credit is shown on each card as the licenses require.
 */
export const TOWN_COVERS: Record<string, { src: number; credit: string }> = {
  uptown: { src: require('../../assets/towns/uptown.jpg'), credit: 'Precisionviews, Cmao20 · CC BY-SA 4.0' },
  university: { src: require('../../assets/towns/university.jpg'), credit: 'Bz3rk · CC BY-SA 3.0' },
  matthews: { src: require('../../assets/towns/matthews.jpg'), credit: 'Jon Platek · CC BY-SA 3.0' },
  concord: { src: require('../../assets/towns/concord.jpg'), credit: 'AlexiusHoratius · CC BY-SA 3.0' },
  huntersville: { src: require('../../assets/towns/huntersville.jpg'), credit: 'Andy Middleton · CC BY 2.0' },
  minthill: { src: require('../../assets/towns/minthill.jpg'), credit: 'Algorhythms · CC BY-SA 4.0' },
  pineville: { src: require('../../assets/towns/pineville.jpg'), credit: 'Deshort · CC BY-SA 3.0' },
};
