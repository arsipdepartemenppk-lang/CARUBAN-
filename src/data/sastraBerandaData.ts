import { safeLocalStorage } from '../utils/safeStorage';
import type { InternalPostItem, PostCommentItem } from '../utils/berandaFeedUtils';

const ANTHOLOGY_STORAGE_PREFIX = 'caruban_antologi_sastra_v1';

export interface AnthologyLocalState {
  likesByPost: Record<string, string[]>;
  favoritesByPost: Record<string, string[]>;
  commentsByPost: Record<string, PostCommentItem[]>;
  readsByPost: Record<string, number>;
}

const EMPTY_LOCAL_STATE: AnthologyLocalState = {
  likesByPost: {},
  favoritesByPost: {},
  commentsByPost: {},
  readsByPost: {},
};

export const ANTOLOGI_SASTRA_BERANDA: InternalPostItem[] = [
  // === BERBAGAI JENIS CERPEN PELAJAR ===
  {
    id: 'antologi-cerpen-pesantren',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'PC IPNU · IPPNU Kab. Cirebon',
    isVerified: true,
    isAnthology: true,
    category: 'Cerpen',
    subGenre: 'Pesantren & Santri',
    title: 'Lampu Minyak di Serambi Kitab Kuning',
    content:
      'Setiap kali azan Subuh selesai berkumandang dari langgar tua Kempek, Zaid selalu menjadi santri pertama yang membuka kembali kitab Fathul Qarib yang sampulnya sudah lusuh.\n\nTeman-teman sekamarnya sering bertanya mengapa ia betah mencatat syarah dengan tinta biru tipis di sela-sela halaman sempit. "Karena setiap huruf yang kita pahami pelan-pelan hari ini," jawab Zaid sambil tersenyum, "suatu saat akan menerangi jalan orang banyak ketika kita pulang ke kampung halaman."\n\nMalam itu listrik padam di seluruh kompleks asrama. Bukannya menutup kitab, tujuh santri berkerumun mengelilingi satu lampu minyak kecil di serambi, melanjutkan musyawarah bab amanah hingga fajar menyapa.',
    tags: ['#Cerpen', '#SantriCirebon', '#Pesantren'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 4,
    readCount: 28,
    status: 'published',
    createdAt: '2026-12-10T06:00:00.000Z',
  },
  {
    id: 'antologi-cerpen-persahabatan',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'Forum Sastra Pelajar Cirebon',
    isVerified: true,
    isAnthology: true,
    category: 'Cerpen',
    subGenre: 'Persahabatan Pelajar',
    title: 'Sepeda Onthel Menuju Makesta',
    content:
      'Rantai sepeda milik Bima putus tepat dua kilometer sebelum balai desa tempat Makesta berlangsung. Hujan gerimis sore itu membuat jalanan menuju lokasi becek dan licin.\n\nRaka, yang sebenarnya sudah tiba lebih dulu di pos registrasi, memilih berbalik arah setelah mendapat kabar lewat pesan singkat. Dengan sepotong tali rafia dan tawa kecil yang memecah cemas, mereka mendorong sepeda itu bergantian menyusuri pematang sawah.\n\n"Organisasi bukan tentang siapa yang sampai paling cepat," ujar Raka saat akhirnya mereka menandatangani daftar hadir dengan seragam basah setengah badan, "tetapi memastikan tidak ada teman seperjuangan yang tertinggal di tengah jalan."',
    tags: ['#Cerpen', '#Makesta', '#Persahabatan'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 3,
    readCount: 34,
    status: 'published',
    createdAt: '2026-12-09T08:30:00.000Z',
  },
  {
    id: 'antologi-cerpen-sejarah',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'LPBM & Pustaka Kader',
    isVerified: true,
    isAnthology: true,
    category: 'Cerpen',
    subGenre: 'Sejarah & Perjuangan',
    title: 'Surat dari Komisariat Tahun Tujuh Puluh',
    content:
      'Di dalam lemari arsip kayu jati milik purna ketua cabang, Nabila menemukan selembar surat bertulis mesin ketik tua bertahun 1972. Kertasnya sudah menguning, tetapi kalimat pembukanya masih terbaca tegas: "Pelajar Nahdliyin harus rajin membaca seperti halnya ia menjaga sopan santun kepada guru."\n\nSurat itu dikirim dari komisariat madrasah terpencil di lereng Gunung Ciremai, berisi laporan sederhana tentang berdirinya taman baca pelajar bermodal tiga belas buku sumbangan warga.\n\nMenutup kembali map tua itu, Nabila segera membuka laptopnya—bertekad memastikan semangat literasi para pendahulu tidak berhenti di lemari arsip, melainkan hidup kembali di ruang baca digital masa kini.',
    tags: ['#Cerpen', '#SejarahPelajar', '#Cirebon'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 5,
    readCount: 41,
    status: 'published',
    createdAt: '2026-12-08T10:15:00.000Z',
  },
  {
    id: 'antologi-cerpen-inspiratif',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'PKPT & Komisariat Cirebon',
    isVerified: true,
    isAnthology: true,
    category: 'Cerpen',
    subGenre: 'Inspiratif & Dakwah',
    title: 'Bangku Kosong di Taman Baca Desa',
    content:
      'Bulan pertama membuka lapak baca gratis di alun-alun kecamatan, hanya ada dua anak kecil yang datang—itupun sekadar berteduh dari terik matahari.\n\nAlih-alih menyerah, rekanita Salma mulai membawa komik sejarah wali, kertas origami, dan dongeng nusantara. Pekan ketiga, bangku panjang di bawah pohon beringin itu penuh dengan tawa anak-anak desa yang berebut membaca halaman bergambar.\n\nDakwah di kalangan pelajar ternyata tidak selalu berdiri di atas podium berpelantang suara. Terkadang ia hadir paling tulus dalam bentuk kesediaan mendengarkan dan sebungkus buku pinjaman.',
    tags: ['#Cerpen', '#DakwahPelajar', '#LiterasiDesa'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 2,
    readCount: 23,
    status: 'published',
    createdAt: '2026-12-07T09:00:00.000Z',
  },
  {
    id: 'antologi-cerpen-fiksimini',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'Mimbar Sastra Pelajar',
    isVerified: true,
    isAnthology: true,
    category: 'Cerpen',
    subGenre: 'Fiksi Mini',
    title: 'Tiga Menit Sebelum Rapat',
    content:
      'Ia datang selalu sepuluh menit lebih awal, merapikan kursi plastik yang masih miring, lalu menulis agenda rapat di papan tulis kecil.\n\nTak pernah namanya disebut di sambutan utama, namun setiap keputusan rapat berjalan lancar karena keikhlasannya merawat hal-hal kecil yang luput dari perhatian.',
    tags: ['#Cerpen', '#FiksiMini', '#Khidmat'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 2,
    readCount: 19,
    status: 'published',
    createdAt: '2026-12-06T14:20:00.000Z',
  },

  // === BERBAGAI MACAM PUISI PELAJAR ===
  {
    id: 'antologi-puisi-religi',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'PC IPNU · IPPNU Kab. Cirebon',
    isVerified: true,
    isAnthology: true,
    category: 'Puisi',
    subGenre: 'Puisi Religi & Sufistik',
    title: 'Munajat Sepertiga Malam di Langgar Kecil',
    content:
      'Di antara detak jam dinding dan desau angin pesisir,\nkupungut kembali nama-Mu dari sisa lelah hari ini.\nIlmu yang kucari di bangku madrasah,\njangan biarkan ia tumbuh menjadi angkuh di kepala.\n\nAjari hatiku tunduk seperti bulir padi,\nyang makin berisi makin mendekat ke bumi,\nmenjaga adab di hadapan kiai dan guru,\nserta lembut menyapa sesama pencari restu.',
    tags: ['#Puisi', '#PuisiReligi', '#Aswaja'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 6,
    readCount: 47,
    status: 'published',
    createdAt: '2026-12-10T04:30:00.000Z',
  },
  {
    id: 'antologi-puisi-perjuangan',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'Forum Sastra Pelajar Cirebon',
    isVerified: true,
    isAnthology: true,
    category: 'Puisi',
    subGenre: 'Puisi Perjuangan & Kebangsaan',
    title: 'Sumpah Pena Pelajar Caruban',
    content:
      'Kami tidak memanggul bambu runcing di medan laga,\nkami memanggul buku, nalar jernih, dan cita-cita bangsa.\nDari pesisir Pantura hingga lereng Ciremai yang teduh,\npanji hijau kami kibarkan dengan kerja yang sungguh.\n\nBelajar tanpa henti menajamkan budi,\nberjuang tanpa pamrih mengabdi negeri,\nbertakwa sebagai jangkar di segala musim,\nagar Indonesia berdiri kokoh dalam rahmat yang alim.',
    tags: ['#Puisi', '#Perjuangan', '#BelajarBerjuangBertakwa'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 5,
    readCount: 39,
    status: 'published',
    createdAt: '2026-12-09T07:00:00.000Z',
  },
  {
    id: 'antologi-puisi-kontemporer',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'Mimbar Sastra Pelajar',
    isVerified: true,
    isAnthology: true,
    category: 'Puisi',
    subGenre: 'Puisi Bebas / Kontemporer',
    title: 'Catatan di Layar Kaca Pukul Sebelas',
    content:
      'Notifikasi berlarian lebih cepat dari langkah kaki kami menuju masjid.\nDi antara linimasa yang bising dan kabar yang tergesa-gesa,\nkita belajar berhenti sejenak: membaca ulang mana kebenaran, mana sekadar gema.\n\nSebab pelajar bukan sekadar pemburu sinyal paling kuat,\nmelainkan penjaga makna di tengah riuh abad yang melesat.',
    tags: ['#Puisi', '#PuisiKontemporer', '#LiterasiDigital'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 3,
    readCount: 31,
    status: 'published',
    createdAt: '2026-12-08T19:45:00.000Z',
  },
  {
    id: 'antologi-puisi-akrostik',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'Komisariat Pelajar Cirebon',
    isVerified: true,
    isAnthology: true,
    category: 'Puisi',
    subGenre: 'Puisi Akrostik',
    title: 'Akrostik: P-E-L-A-J-A-R',
    content:
      'P — Penjaga cahaya ilmu di sekolah dan pesantren\nE — Enggan lelah merawat persaudaraan kader\nL — Luruskan niat dalam khidmat dan belajar\nA — Akhlak mulia menjadi perhiasan di tiap langkah\nJ — Jaga tradisi ulama di tengah arus zaman\nA — Amalkan ilmu dengan ketulusan hati\nR — Rangkul sesama menuju masa depan berdikari',
    tags: ['#Puisi', '#PuisiAkrostik', '#PelajarNU'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 4,
    readCount: 33,
    status: 'published',
    createdAt: '2026-12-07T13:10:00.000Z',
  },
  {
    id: 'antologi-puisi-soneta',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'Forum Sastra Pelajar Cirebon',
    isVerified: true,
    isAnthology: true,
    category: 'Puisi',
    subGenre: 'Soneta Pelajar',
    title: 'Senja di Halaman Madrasah',
    content:
      'Ketika lonceng sore berdentang perlahan,\nbuku-buku dilipat bersama harapan esok hari,\nlangkah remaja berpadu di halaman berpasir,\nmembawa pulang doa guru yang tak pernah letih.\n\nAngin membawa kabar dari ruang kelas sunyi,\ntentang mimpi besar yang ditulis diam-diam,\ndari tangan-tangan muda penuh keberanian,\nmenjaga amanah negeri tanpa pernah padam.\n\nBiarkan waktu menguji ketekunan langkah,\nsebab ilmu yang disiram dengan adab mulia,\ntak akan layu diterpa ragu dan lelah.\n\nDi sinilah tunas peradaban mulai menyala,\ndari bangku sederhana menuju cakrawala luas,\nbersama cahaya iman yang tak pernah pupus.',
    tags: ['#Puisi', '#Soneta', '#Madrasah'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 3,
    readCount: 25,
    status: 'published',
    createdAt: '2026-12-06T16:40:00.000Z',
  },
  {
    id: 'antologi-puisi-haiku',
    authorUid: 'redaksi-pustaka-cirebon',
    authorName: 'Redaksi Pustaka Pelajar',
    authorInstitution: 'Mimbar Sastra Pelajar',
    isVerified: true,
    isAnthology: true,
    category: 'Puisi',
    subGenre: 'Haiku Pelajar',
    title: 'Tiga Haiku Pagi Santri',
    content:
      'Embun di halaman\nLangkah kecil ke mushola\nIlmu pun mekar\n\nTinta di buku\nDoa ibu dalam saku\nBekal melangkah\n\nLampu meredup\nMalam menutup lembar\nEsok belajar',
    tags: ['#Puisi', '#Haiku', '#PagiSantri'],
    likes: [],
    favorites: [],
    comments: [],
    citationCount: 2,
    readCount: 22,
    status: 'published',
    createdAt: '2026-12-05T05:30:00.000Z',
  },
];

function getStorageKey(uid?: string | null): string {
  return `${ANTHOLOGY_STORAGE_PREFIX}:${uid || 'guest'}`;
}

export function loadAnthologyState(uid?: string | null): AnthologyLocalState {
  try {
    const raw = safeLocalStorage.getItem(getStorageKey(uid));
    if (!raw) return EMPTY_LOCAL_STATE;
    const parsed = JSON.parse(raw);
    return {
      likesByPost: parsed?.likesByPost || {},
      favoritesByPost: parsed?.favoritesByPost || {},
      commentsByPost: parsed?.commentsByPost || {},
      readsByPost: parsed?.readsByPost || {},
    };
  } catch {
    return EMPTY_LOCAL_STATE;
  }
}

export function saveAnthologyState(
  state: AnthologyLocalState,
  uid?: string | null
): void {
  try {
    safeLocalStorage.setItem(getStorageKey(uid), JSON.stringify(state));
  } catch {
    // Ignore storage write error in constrained browsers
  }
}

export function isAnthologyPostId(postId?: string | null): boolean {
  return Boolean(postId && postId.startsWith('antologi-'));
}

export function mergeAnthologyWithLocalState(
  localState: AnthologyLocalState
): InternalPostItem[] {
  return ANTOLOGI_SASTRA_BERANDA.map((item) => {
    const localLikes = localState.likesByPost[item.id] || [];
    const localFavs = localState.favoritesByPost[item.id] || [];
    const localComments = localState.commentsByPost[item.id] || [];
    const localReads = localState.readsByPost[item.id] || 0;
    return {
      ...item,
      likes: localLikes,
      favorites: localFavs,
      comments: localComments,
      readCount: Number(item.readCount || 0) + localReads,
    };
  });
}
