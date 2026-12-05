export interface AmaliahVerse {
  label?: string;
  countBadge?: string;
  countTarget?: number;
  arabic: string;
  latin: string;
  translation: string;
  note?: string;
}

export interface AmaliahStructuredPage {
  title: string;
  subtitle?: string;
  content: string;
  items: AmaliahVerse[];
}

export const TAHLILAN_PAGES: AmaliahStructuredPage[] = [
  {
    title: '1. Pengantar & Hadlarah Al-Fatihah (Tawasul)',
    subtitle: 'Mengirimkan hadiah pahala bacaan Al-Fatihah kepada Nabi Muhammad SAW, para ulama, muassis NU, hingga ahli kubur yang dituju.',
    content: '',
    items: [
      {
        label: 'Hadlarah 1 — Kepada Nabi Muhammad SAW',
        countBadge: 'Al-Fatihah 1x',
        arabic:
          'إِلَى حَضْرَةِ النَّبِيِّ الْمُصْطَفَى سَيِّدِنَا وَمَوْلَانَا مُحَمَّدٍ صَلَّى اللّٰهُ عَلَيْهِ وَسَلَّمَ وَعَلَى آلِهِ وَأَزْوَاجِهِ وَأَوْلَادِهِ وَذُرِّيَّاتِهِ وَأَهْلِ بَيْتِهِ الْكِرَامِ، شَيْءٌ لِلّٰهِ لَهُمُ الْفَاتِحَةُ...',
        latin:
          "Ilaa hadhratin-nabiyyil-mushthafaa sayyidinaa wa maulaanaa Muhammadin shallallaahu 'alaihi wa sallama wa 'alaa aalihii wa azwaajihii wa aulaadihii wa dzurriyyaatihii wa ahli baitihil-kiraam, syai-un lillaahi lahumul-faatihah...",
        translation:
          'Kepada hadirat Nabi pilihan, junjungan dan tuan kita Nabi Muhammad SAW, beserta keluarga, para istri, putra-putri, keturunan, dan ahlul bait beliau yang mulia. Semata-mata karena Allah, Al-Fatihah untuk mereka...',
        note: 'Setelah imam mengucapkan "Al-Fatihah", jamaah bersama-sama membaca Surat Al-Fatihah 1 kali.'
      },
      {
        label: 'Hadlarah 2 — Para Nabi, Sahabat, Wali & Ulama',
        countBadge: 'Al-Fatihah 1x',
        arabic:
          'ثُمَّ إِلَى حَضَرَاتِ إِخْوَانِهِ مِنَ الْأَنْبِيَاءِ وَالْمُرْسَلِينَ، وَالْأَوْلِيَاءِ وَالشُّهَدَاءِ وَالصَّالِحِينَ، وَالصَّحَابَةِ وَالتَّابِعِينَ، وَالْعُلَمَاءِ الْعَامِلِينَ، وَالْمُصَنِّفِينَ الْمُخْلِصِينَ، وَجَمِيعِ الْمَلَائِكَةِ الْمُقَرَّبِينَ، خُصُوصًا سَيِّدَنَا الشَّيْخَ عَبْدَ الْقَادِرِ الْجَيْلَانِي رَضِيَ اللّٰهُ عَنْهُ، وَسَيِّدَنَا الشَّيْخَ شَرِيفَ هِدَايَةِ اللّٰهِ (سُونَانْ غُونُونْغْ جَاتِي سِيرْبُونْ)، وَسَيِّدَنَا شَيْخَ مَبَاهْ كُوُو سَانْغْكَانْ، شَيْءٌ لِلّٰهِ لَهُمُ الْفَاتِحَةُ...',
        latin:
          "Tsumma ilaa hadharaati ikhwaanihii minal-anbiyaa-i wal-mursaliin, wal-auliyaa-i wasy-syuhadaa-i wash-shaalihiin, wash-shahaabati wat-taabi'iin, wal-'ulamaa-il-'aamiliin, wal-mushannifiinal-mukhlishiin, wa jamii'il-malaa-ikatil-muqarrabiin, khushuushan sayyidanas-syaikha 'Abdal-Qaadir al-Jailaanii radhiyallaahu 'anhu, wa sayyidanas-syaikha Syariif Hidaayatallaah (Sunan Gunung Jati Cirebon), wa sayyidanaa Syaikha Mbah Kuwu Sangkan, syai-un lillaahi lahumul-faatihah...",
        translation:
          'Kemudian kepada hadirat saudara-saudara beliau dari kalangan para nabi dan rasul, para wali, syuhada, orang-orang shalih, para sahabat, tabi\'in, ulama yang mengamalkan ilmunya, para pengarang kitab yang ikhlas, serta seluruh malaikat muqarrabin; khususnya Syekh Abdul Qadir Al-Jailani RA, Syekh Syarif Hidayatullah (Sunan Gunung Jati Cirebon), dan Syekh Mbah Kuwu Sangkan. Semata-mata karena Allah, Al-Fatihah untuk mereka...',
        note: 'Membaca Surat Al-Fatihah 1 kali.'
      },
      {
        label: 'Hadlarah 3 — Muassis NU, IPNU-IPPNU & Para Guru',
        countBadge: 'Al-Fatihah 1x',
        arabic:
          'ثُمَّ إِلَى أَرْوَاحِ مُؤَسِّسِي جَمْعِيَّةِ نَهْضَةِ الْعُلَمَاءِ: خُصُوصًا حَضْرَةَ الشَّيْخِ كِيَاهِي حَاجِي هَاشِمْ أَشْعَرِي، وَالشَّيْخَ عَبْدَ الْوَهَّابِ حَسْبُ اللّٰهِ، وَالشَّيْخَ بِشْرِي شَنْسُورِي، وَمُؤَسِّسِي إِتِّحَادِ طَلَبَةِ نَهْضَةِ الْعُلَمَاءِ (IPNU): الدُّكْتُورْ كِيَاهِي حَاجِي طَلْحَةَ مَنْصُورْ، وَمُؤَسِّسِي إِتِّحَادِ طَالِبَاتِ نَهْضَةِ الْعُلَمَاءِ (IPPNU): نْيَائِي حَاجَّةْ عُمْرَةْ مَحْفُوظَةْ، وَجَمِيعِ مَشَايِخِنَا وَأَسَاتِذَتِنَا، شَيْءٌ لِلّٰهِ لَهُمُ الْفَاتِحَةُ...',
        latin:
          "Tsumma ilaa arwaahi mu-assisii jam'iyyati Nahdlatil-'Ulamaa-i: khushuushan hadhratas-syaikha KH. Hasyim Asy'ari, was-syaikha KH. Abdul Wahhab Hasbullah, was-syaikha KH. Bisri Syansuri, wa mu-assisii Ittihaadi Thalabati Nahdlatil-'Ulamaa-i (IPNU) Dr. KH. Tolchah Mansoer, wa mu-assisii Ittihaadi Thaalibaati Nahdlatil-'Ulamaa-i (IPPNU) Nyai Hj. Umroh Mahfudzoh, wa jamii'i masyaayikhinaa wa asaatidzatinaa, syai-un lillaahi lahumul-faatihah...",
        translation:
          'Kemudian kepada arwah para pendiri Jam\'iyah Nahdlatul Ulama: khususnya Hadratussyaikh KH. Hasyim Asy\'ari, KH. Abdul Wahab Hasbullah, KH. Bisri Syansuri, pendiri IPNU Prof. Dr. KH. Tolchah Mansoer, pendiri IPPNU Nyai Hj. Umroh Mahfudzoh, serta seluruh masyayikh dan guru-guru kami. Semata-mata karena Allah, Al-Fatihah untuk mereka...',
        note: 'Membaca Surat Al-Fatihah 1 kali.'
      },
      {
        label: 'Hadlarah 4 — Ahli Kubur & Shahibul Hajat',
        countBadge: 'Al-Fatihah 1x',
        arabic:
          'ثُمَّ إِلَى أَرْوَاحِ جَمِيعِ أَهْلِ الْقُبُورِ مِنَ الْمُسْلِمِينَ وَالْمُسْلِمَاتِ، وَالْمُؤْمِنِينَ وَالْمُؤْمِنَاتِ، مِنْ مَشَارِقِ الْأَرْضِ إِلَى مَغَارِبِهَا بَرِّهَا وَبَحْرِهَا، خُصُوصًا إِلَى آبَائِنَا وَأُمَّهَاتِنَا وَأَجْدَادِنَا وَجَدَّاتِنَا وَمَشَايِخِنَا وَمَشَايِخِ مَشَايِخِنَا وَلِمَنِ اجْتَمَعْنَا هَهُنَا بِسَبَبِهِ وَلِأَجْلِهِ... غَفَرَ اللّٰهُ لَهُمْ وَرَحِمَهُمْ وَعَافَاهُمْ وَاعْفُ عَنْهُمْ، شَيْءٌ لِلّٰهِ لَهُمُ الْفَاتِحَةُ...',
        latin:
          "Tsumma ilaa arwaahi jamii'i ahlil-qubuuri minal-muslimiina wal-muslimaat, wal-mu'miniina wal-mu'minaat, min masyaariqil-ardhi ilaa maghaaribihaa barrihaa wa bahrihaa, khushuushan ilaa aabaa-inaa wa ummahaatinaa wa ajdaadinaa wa jaddaatinaa wa masyaayikhinaa wa masyaayikhi masyaayikhinaa wa limanijtama'naa haahunaa bisababihii wa li-ajlihii... Ghafarallaahu lahum wa rahimahum wa 'aafaahum wa'fu 'anhum, syai-un lillaahi lahumul-faatihah...",
        translation:
          'Kemudian kepada arwah seluruh ahli kubur dari kalangan kaum muslimin dan muslimat, mukminin dan mukminat, dari timur hingga barat bumi baik di darat maupun di lautan; khususnya kepada bapak-bapak kami, ibu-ibu kami, kakek-nenek kami, guru-guru kami, dan khususnya kepada ruh almarhum/almarhumah yang menjadi sebab kami berkumpul di sini... Semoga Allah mengampuni, merahmati, mensejahterakan, dan memaafkan mereka. Al-Fatihah...',
        note: 'Sebutkan nama almarhum/almarhumah yang dikhususkan, lalu baca Surat Al-Fatihah 1 kali.'
      },
      {
        label: 'Bacaan Surat Al-Fatihah',
        countBadge: '1x',
        arabic:
          'أَعُوذُ بِاللّٰهِ مِنَ الشَّيْطَانِ الرَّجِيمِ\nبِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ ۝ اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ ۝ الرَّحْمٰنِ الرَّحِيمِ ۝ مَالِكِ يَوْمِ الدِّينِ ۝ إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ ۝ اهْدِنَا الصِّرَاطَ الْمُسْتَقِيمَ ۝ صِرَاطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ الْمَغْضُوبِ عَلَيْهِمْ وَلَا الضَّالِّينَ ۝ آمِينَ',
        latin:
          "A'uudzu billaahi minasy-syaithaanir-rajiim. Bismillaahir-rahmaanir-rahiim. Al-hamdu lillaahi rabbil-'aalamiin. Ar-rahmaanir-rahiim. Maaliki yaumid-diin. Iyyaaka na'budu wa iyyaaka nasta'iin. Ihdinash-shiraathal-mustaqiim. Shiraathalladziina an'amta 'alaihim ghairil-maghdhuubi 'alaihim wa ladh-dhaalliin. Aamiin.",
        translation:
          'Aku berlindung kepada Allah dari godaan setan yang terkutuk. Dengan menyebut nama Allah Yang Maha Pengasih lagi Maha Penyayang. Segala puji bagi Allah, Tuhan semesta alam. Yang Maha Pengasih lagi Maha Penyayang. Pemilik hari pembalasan. Hanya kepada Engkaulah kami menyembah dan hanya kepada Engkaulah kami memohon pertolongan. Tunjukilah kami jalan yang lurus, (yaitu) jalan orang-orang yang telah Engkau beri nikmat kepadanya; bukan (jalan) mereka yang dimurkai dan bukan (pula jalan) mereka yang sesat. Kabulkanlah.'
      }
    ]
  },
  {
    title: '2. Surat Al-Ikhlas (3x), Tahlil & Takbir',
    subtitle: 'Membaca Surat Al-Ikhlas sebanyak 3 kali, lalu ditutup dengan tahlil pendek dan takbir.',
    content: '',
    items: [
      {
        label: 'QS. Al-Ikhlas Ayat 1–4',
        countBadge: 'Dibaca 3x',
        countTarget: 3,
        arabic:
          'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ\nقُلْ هُوَ اللّٰهُ أَحَدٌ ۝ اللّٰهُ الصَّمَدُ ۝ لَمْ يَلِدْ وَلَمْ يُولَدْ ۝ وَلَمْ يَكُنْ لَهُ كُفُوًا أَحَدٌ ۝',
        latin:
          'Bismillaahir-rahmaanir-rahiim. Qul huwallaahu ahad. Allaahush-shamad. Lam yalid wa lam yuulad. Wa lam yakul lahuu kufuwan ahad.',
        translation:
          'Dengan nama Allah Yang Maha Pengasih lagi Maha Penyayang. Katakanlah (Muhammad): "Dialah Allah, Yang Maha Esa. Allah adalah Tuhan tempat meminta segala sesuatu. Dia tidak beranak dan tidak pula diperanakkan. Dan tidak ada sesuatu pun yang setara dengan Dia."'
      },
      {
        label: 'Tahlil & Takbir Jeda',
        countBadge: '1x',
        arabic: 'لَا إِلٰهَ إِلَّا اللّٰهُ وَاللّٰهُ أَكْبَرُ وَلِلّٰهِ الْحَمْدُ',
        latin: 'Laa ilaaha illallaahu wallaahu akbar wa lillaahil-hamd.',
        translation: 'Tiada Tuhan selain Allah, Allah Maha Besar, dan segala puji bagi Allah.'
      }
    ]
  },
  {
    title: '3. Surat Al-Falaq (1x), Tahlil & Takbir',
    subtitle: 'Membaca Surat Al-Falaq 1 kali dan dilanjutkan tahlil serta takbir.',
    content: '',
    items: [
      {
        label: 'QS. Al-Falaq Ayat 1–5',
        countBadge: 'Dibaca 1x',
        arabic:
          'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ\nقُلْ أَعُوذُ بِرَبِّ الْفَلَقِ ۝ مِنْ شَرِّ مَا خَلَقَ ۝ وَمِنْ شَرِّ غَاسِقٍ إِذَا وَقَبَ ۝ وَمِنْ شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ ۝ وَمِنْ شَرِّ حَاسِدٍ إِذَا حَسَدَ ۝',
        latin:
          "Bismillaahir-rahmaanir-rahiim. Qul a'uudzu birabbil-falaq. Min syarri maa khalaq. Wa min syarri ghaasiqin idzaa waqab. Wa min syarrin-naffaatsaati fil-'uqad. Wa min syarri haasidin idzaa hasad.",
        translation:
          'Dengan nama Allah Yang Maha Pengasih lagi Maha Penyayang. Katakanlah: "Aku berlindung kepada Tuhan yang menguasai waktu subuh, dari kejahatan makhluk-Nya, dan dari kejahatan malam apabila telah gelap gulita, dan dari kejahatan wanita-wanita tukang sihir yang meniup pada buhul-buhul (talinya), dan dari kejahatan orang yang dengki apabila ia dengki."'
      },
      {
        label: 'Tahlil & Takbir Jeda',
        countBadge: '1x',
        arabic: 'لَا إِلٰهَ إِلَّا اللّٰهُ وَاللّٰهُ أَكْبَرُ وَلِلّٰهِ الْحَمْدُ',
        latin: 'Laa ilaaha illallaahu wallaahu akbar wa lillaahil-hamd.',
        translation: 'Tiada Tuhan selain Allah, Allah Maha Besar, dan segala puji bagi Allah.'
      }
    ]
  },
  {
    title: '4. Surat An-Nas (1x), Tahlil & Takbir',
    subtitle: 'Membaca Surat An-Nas 1 kali dan dilanjutkan tahlil serta takbir.',
    content: '',
    items: [
      {
        label: 'QS. An-Nas Ayat 1–6',
        countBadge: 'Dibaca 1x',
        arabic:
          'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ\nقُلْ أَعُوذُ بِرَبِّ النَّاسِ ۝ مَلِكِ النَّاسِ ۝ إِلٰهِ النَّاسِ ۝ مِنْ شَرِّ الْوَسْوَاسِ الْخَنَّاسِ ۝ الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ ۝ مِنَ الْجِنَّةِ وَالنَّاسِ ۝',
        latin:
          "Bismillaahir-rahmaanir-rahiim. Qul a'uudzu birabbin-naas. Malikin-naas. Ilaahin-naas. Min syarril-waswaasil-khannaas. Alladzii yuwaswisu fii shuduurin-naas. Minal-jinnati wan-naas.",
        translation:
          'Dengan nama Allah Yang Maha Pengasih lagi Maha Penyayang. Katakanlah: "Aku berlindung kepada Tuhan (yang memelihara dan menguasai) manusia. Raja manusia. Sembahan manusia. Dari kejahatan (bisikan) setan yang biasa bersembunyi, yang membisikkan (kejahatan) ke dalam dada manusia, dari (golongan) jin dan manusia."'
      },
      {
        label: 'Tahlil & Takbir Jeda',
        countBadge: '1x',
        arabic: 'لَا إِلٰهَ إِلَّا اللّٰهُ وَاللّٰهُ أَكْبَرُ وَلِلّٰهِ الْحَمْدُ',
        latin: 'Laa ilaaha illallaahu wallaahu akbar wa lillaahil-hamd.',
        translation: 'Tiada Tuhan selain Allah, Allah Maha Besar, dan segala puji bagi Allah.'
      }
    ]
  },
  {
    title: '5. Surat Al-Fatihah & Awal Surat Al-Baqarah (1–5)',
    subtitle: 'Membaca Surat Al-Fatihah 1 kali dilanjutkan 5 ayat pertama Surat Al-Baqarah.',
    content: '',
    items: [
      {
        label: 'QS. Al-Fatihah Ayat 1–7',
        countBadge: 'Dibaca 1x',
        arabic:
          'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ ۝ اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ ۝ الرَّحْمٰنِ الرَّحِيمِ ۝ مَالِكِ يَوْمِ الدِّينِ ۝ إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ ۝ اهْدِنَا الصِّرَاطَ الْمُسْتَقِيمَ ۝ صِرَاطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ الْمَغْضُوبِ عَلَيْهِمْ وَلَا الضَّالِّينَ ۝ آمِينَ',
        latin:
          "Bismillaahir-rahmaanir-rahiim. Al-hamdu lillaahi rabbil-'aalamiin. Ar-rahmaanir-rahiim. Maaliki yaumid-diin. Iyyaaka na'budu wa iyyaaka nasta'iin. Ihdinash-shiraathal-mustaqiim. Shiraathalladziina an'amta 'alaihim ghairil-maghdhuubi 'alaihim wa ladh-dhaalliin. Aamiin.",
        translation:
          'Dengan menyebut nama Allah Yang Maha Pengasih lagi Maha Penyayang. Segala puji bagi Allah, Tuhan semesta alam. Yang Maha Pengasih lagi Maha Penyayang. Pemilik hari pembalasan. Hanya kepada Engkaulah kami menyembah dan hanya kepada Engkaulah kami memohon pertolongan. Tunjukilah kami jalan yang lurus, (yaitu) jalan orang-orang yang telah Engkau beri nikmat kepadanya; bukan (jalan) mereka yang dimurkai dan bukan (pula jalan) mereka yang sesat. Kabulkanlah.'
      },
      {
        label: 'QS. Al-Baqarah Ayat 1–5',
        countBadge: 'Dibaca 1x',
        arabic:
          'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ\nالم ۝ ذٰلِكَ الْكِتَابُ لَا رَيْبَ فِيهِ هُدًى لِلْمُتَّقِينَ ۝ الَّذِينَ يُؤْمِنُونَ بِالْغَيْبِ وَيُقِيمُونَ الصَّلَاةَ وَمِمَّا رَزَقْنَاهُمْ يُنْفِقُونَ ۝ وَالَّذِينَ يُؤْمِنُونَ بِمَا أُنْزِلَ إِلَيْكَ وَمَا أُنْزِلَ مِنْ قَبْلِكَ وَبِالْآخِرَةِ هُمْ يُوقِنُونَ ۝ أُولٰئِكَ عَلَى هُدًى مِنْ رَبِّهِمْ وَأُولٰئِكَ هُمُ الْمُفْلِحُونَ ۝',
        latin:
          "Bismillaahir-rahmaanir-rahiim. Alif laam miim. Dzaalikal-kitaabu laa raiba fiihi hudal-lil-muttaqiin. Alladziina yu'minuuna bil-ghaibi wa yuqiimuunash-shalaata wa mimmaa razaqnaahum yunfiquun. Walladziina yu'minuuna bimaa unzila ilaika wa maa unzila min qablika wa bil-aakhirati hum yuuqinuun. Ulaa-ika 'alaa hudam mir-rabbihim wa ulaa-ika humul-muflihuun.",
        translation:
          'Dengan nama Allah Yang Maha Pengasih lagi Maha Penyayang. Alif Lam Mim. Kitab (Al-Qur\'an) ini tidak ada keraguan padanya; petunjuk bagi mereka yang bertakwa, (yaitu) mereka yang beriman kepada yang gaib, melaksanakan shalat, dan menginfakkan sebagian rezeki yang Kami berikan kepada mereka, dan mereka yang beriman kepada (Al-Qur\'an) yang diturunkan kepadamu dan (kitab-kitab) yang telah diturunkan sebelum engkau, serta mereka yakin akan adanya akhirat. Merekalah yang mendapat petunjuk dari Tuhannya, dan mereka itulah orang-orang yang beruntung.'
      }
    ]
  },
  {
    title: '6. Ayat Tauhid & Ayat Kursi (Al-Baqarah: 163 & 255)',
    subtitle: 'Membaca penegasan keesaan Allah (QS. Al-Baqarah: 163) dilanjutkan Ayat Kursi.',
    content: '',
    items: [
      {
        label: 'QS. Al-Baqarah Ayat 163',
        countBadge: 'Dibaca 1x',
        arabic: 'وَإِلٰهُكُمْ إِلٰهٌ وَاحِدٌ لَا إِلٰهَ إِلَّا هُوَ الرَّحْمٰنُ الرَّحِيمُ ۝',
        latin: 'Wa ilaahukum ilaahuw waahidul laa ilaaha illaa huwar-rahmaanur-rahiim.',
        translation:
          'Dan Tuhan kamu adalah Tuhan Yang Maha Esa, tidak ada Tuhan selain Dia, Yang Maha Pengasih lagi Maha Penyayang.'
      },
      {
        label: 'Ayat Kursi — QS. Al-Baqarah Ayat 255',
        countBadge: 'Dibaca 1x',
        arabic:
          'اَللّٰهُ لَا إِلٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ، لَا تَأْخُذُهُ سِنَةٌ وَلَا نَوْمٌ، لَهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الْأَرْضِ، مَنْ ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلَّا بِإِذْنِهِ، يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ، وَلَا يُحِيطُونَ بِشَيْءٍ مِنْ عِلْمِهِ إِلَّا بِمَا شَاءَ، وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالْأَرْضَ، وَلَا يَئُودُهُ حِفْظُهُمَا، وَهُوَ الْعَلِيُّ الْعَظِيمُ ۝',
        latin:
          "Allaahu laa ilaaha illaa huwal-hayyul-qayyuum, laa ta'khudzuhuu sinatuw wa laa naum, lahuu maa fis-samaawaati wa maa fil-ardh, man dzalladzii yasyfa'u 'indahuu illaa bi-idznih, ya'lamu maa baina aidiihim wa maa khalfahum, wa laa yuhiithuuna bisyai-in min 'ilmihii illaa bimaa syaa-a, wasi'a kursiyyuhus-samaawaati wal-ardh, wa laa ya-uuduhuu hifzhuhumaa wa huwal-'aliyyul-'azhiim.",
        translation:
          'Allah, tidak ada Tuhan selain Dia Yang Maha Hidup lagi terus-menerus mengurus (makhluk-Nya), tidak mengantuk dan tidak tidur. Milik-Nya apa yang ada di langit dan apa yang ada di bumi. Tidak ada yang dapat memberi syafaat di sisi-Nya tanpa izin-Nya. Dia mengetahui apa yang di hadapan mereka dan apa yang di belakang mereka, dan mereka tidak mengetahui sesuatu pun tentang ilmu-Nya melainkan apa yang Dia kehendaki. Kursi-Nya meliputi langit dan bumi. Dan Dia tidak merasa berat memelihara keduanya, dan Dia Maha Tinggi lagi Maha Besar.'
      }
    ]
  },
  {
    title: '7. Akhir Surat Al-Baqarah (Ayat 284–286)',
    subtitle: 'Tiga ayat penutup Surat Al-Baqarah beserta permohonan ampunan.',
    content: '',
    items: [
      {
        label: 'QS. Al-Baqarah Ayat 284',
        arabic:
          'لِلّٰهِ مَا فِي السَّمَاوَاتِ وَمَا فِي الْأَرْضِ، وَإِنْ تُبْدُوا مَا فِي أَنْفُسِكُمْ أَوْ تُخْفُوهُ يُحَاسِبْكُمْ بِهِ اللّٰهُ، فَيَغْفِرُ لِمَنْ يَشَاءُ وَيُعَذِّبُ مَنْ يَشَاءُ، وَاللّٰهُ عَلَى كُلِّ شَيْءٍ قَدِيرٌ ۝',
        latin:
          "Lillaahi maa fis-samaawaati wa maa fil-ardh, wa in tubduu maa fii anfusikum au tukhfuuhu yuhaasibkum bihillaah, fayaghfiru limay yasyaa-u wa yu'adzdzibu may yasyaa-u, wallaahu 'alaa kulli syai-in qadiir.",
        translation:
          'Milik Allah-lah apa yang ada di langit dan apa yang ada di bumi. Jika kamu menyatakan apa yang ada di dalam hatimu atau kamu menyembunyikannya, niscaya Allah memperhitungkannya bagimu. Dia mengampuni siapa yang Dia kehendaki dan mengazab siapa yang Dia kehendaki. Allah Maha Kuasa atas segala sesuatu.'
      },
      {
        label: 'QS. Al-Baqarah Ayat 285',
        arabic:
          'آمَنَ الرَّسُولُ بِمَا أُنْزِلَ إِلَيْهِ مِنْ رَبِّهِ وَالْمُؤْمِنُونَ، كُلٌّ آمَنَ بِاللّٰهِ وَمَلَائِكَتِهِ وَكُتُبِهِ وَرُسُلِهِ، لَا نُفَرِّقُ بَيْنَ أَحَدٍ مِنْ رُسُلِهِ، وَقَالُوا سَمِعْنَا وَأَطَعْنَا غُفْرَانَكَ رَبَّنَا وَإِلَيْكَ الْمَصِيرُ ۝',
        latin:
          "Aamanar-rasuulu bimaa unzila ilaihi mir-rabbihii wal-mu'minuun, kullun aamana billaahi wa malaa-ikatihii wa kutubihii wa rusulih, laa nufarriqu baina ahadim mir-rusulih, wa qaaluu sami'naa wa atha'naa ghufraanaka rabbanaa wa ilaikal-mashiir.",
        translation:
          'Rasul (Muhammad) beriman kepada apa yang diturunkan kepadanya dari Tuhannya, demikian pula orang-orang yang beriman. Semua beriman kepada Allah, malaikat-malaikat-Nya, kitab-kitab-Nya, dan rasul-rasul-Nya. (Mereka berkata): "Kami tidak membeda-bedakan seorang pun dari rasul-rasul-Nya." Dan mereka berkata: "Kami dengar dan kami taat. Ampunilah kami ya Tuhan kami, dan kepada-Mu tempat (kami) kembali."'
      },
      {
        label: 'QS. Al-Baqarah Ayat 286',
        arabic:
          'لَا يُكَلِّفُ اللّٰهُ نَفْسًا إِلَّا وُسْعَهَا، لَهَا مَا كَسَبَتْ وَعَلَيْهَا مَا اكْتَسَبَتْ، رَبَّنَا لَا تُؤَاخِذْنَا إِنْ نَسِينَا أَوْ أَخْطَأْنَا، رَبَّنَا وَلَا تَحْمِلْ عَلَيْنَا إِصْرًا كَمَا حَمَلْتَهُ عَلَى الَّذِينَ مِنْ قَبْلِنَا، رَبَّنَا وَلَا تُحَمِّلْنَا مَا لَا طَاقَةَ لَنَا بِهِ، وَاعْفُ عَنَّا وَاغْفِرْ لَنَا وَارْحَمْنَا (×٣/×٧)، أَنْتَ مَوْلَانَا فَانْصُرْنَا عَلَى الْقَوْمِ الْكَافِرِينَ ۝',
        latin:
          "Laa yukallifullaahu nafsan illaa wus'ahaa, lahaa maa kasabat wa 'alaihaa maktasabat, rabbanaa laa tu-aakhidznaa in nasiinaa au akhtha'naa, rabbanaa wa laa tahmil 'alainaa ishran kamaa hamaltahuu 'alalladziina min qablinaa, rabbanaa wa laa tuhammilnaa maa laa thaaqata lanaa bih, wa'fu 'annaa waghfir lanaa warhamnaa (3x/7x), anta maulaanaa fanshurnaa 'alal-qaumil-kaafiriin.",
        translation:
          'Allah tidak membebani seseorang melainkan sesuai dengan kesanggupannya. Ia mendapat pahala dari (kebajikan) yang dikerjakannya dan mendapat siksa dari (kejahatan) yang diperbuatnya. (Mereka berdoa): "Ya Tuhan kami, janganlah Engkau hukum kami jika kami lupa atau kami salah. Ya Tuhan kami, janganlah Engkau bebani kami dengan beban yang berat sebagaimana Engkau bebankan kepada orang-orang sebelum kami. Ya Tuhan kami, janganlah Engkau pikulkan kepada kami apa yang tak sanggup kami memikulnya. Maafkanlah kami, ampunilah kami, dan rahmatilah kami (3x/7x). Engkaulah penolong kami, maka tolonglah kami menghadapi orang-orang kafir."',
        note: 'Pada lafaz "Wa\'fu \'annaa waghfir lanaa warhamnaa" dalam tradisi tahlilan Nahdliyin lazim diulang 3 kali atau 7 kali.'
      }
    ]
  },
  {
    title: '8. Doa Rahmat, Ayat Tathhir & Ayat Shalawat',
    subtitle: 'Memohon curahan rahmat Allah SWT dan membaca ayat kemuliaan Ahlul Bait serta perintah bershalawat.',
    content: '',
    items: [
      {
        label: 'Permohonan Rahmat',
        countBadge: 'Dibaca 7x',
        countTarget: 7,
        arabic: 'اِرْحَمْنَا يَا أَرْحَمَ الرَّاحِمِينَ',
        latin: 'Irhamnaa yaa arhamar-raahimiin.',
        translation: 'Rahmatilah kami wahai Tuhan Yang Maha Pengasih di antara para pengasih.'
      },
      {
        label: 'QS. Hud Ayat 73',
        arabic: 'رَحْمَتُ اللّٰهِ وَبَرَكَاتُهُ عَلَيْكُمْ أَهْلَ الْبَيْتِ إِنَّهُ حَمِيدٌ مَجِيدٌ ۝',
        latin: "Rahmatullaahi wa barakaatuhuu 'alaikum ahlal-baiti innahuu hamiidum majiid.",
        translation:
          'Rahmat Allah dan keberkahan-Nya (dicurahkan) atas kamu, wahai ahlul bait! Sesungguhnya Allah Maha Terpuji lagi Maha Pemurah.'
      },
      {
        label: 'QS. Al-Ahzab Ayat 33 (Ayat Tathhir)',
        arabic: 'إِنَّمَا يُرِيدُ اللّٰهُ لِيُذْهِبَ عَنْكُمُ الرِّجْسَ أَهْلَ الْبَيْتِ وَيُطَهِّرَكُمْ تَطْهِيرًا ۝',
        latin: "Innamaa yuriidullaahu liyudzhiba 'ankumur-rijsa ahlal-baiti wa yuthahhirakum tath-hiiraa.",
        translation:
          'Sesungguhnya Allah bermaksud hendak menghilangkan dosa dari kamu, wahai ahlul bait, dan membersihkan kamu sebersih-bersihnya.'
      },
      {
        label: 'QS. Al-Ahzab Ayat 56 (Ayat Shalawat)',
        arabic: 'إِنَّ اللّٰهَ وَمَلَائِكَتَهُ يُصَلُّونَ عَلَى النَّبِيِّ، يَا أَيُّهَا الَّذِينَ آمَنُوا صَلُّوا عَلَيْهِ وَسَلِّمُوا تَسْلِيمًا ۝',
        latin:
          "Innallaaha wa malaa-ikatahuu yushalluuna 'alan-nabiyyi, yaa ayyuhalladziina aamanuu shalluu 'alaihi wa sallimuu tasliimaa.",
        translation:
          'Sesungguhnya Allah dan para malaikat-Nya bershalawat untuk Nabi. Wahai orang-orang yang beriman! Bershalawatlah kamu untuk Nabi dan ucapkanlah salam dengan penuh penghormatan kepadanya.'
      }
    ]
  },
  {
    title: '9. Shalawat Afdhalash Shalaati (3x) & Hauqalah',
    subtitle: 'Tiga putaran shalawat agung disertai keridhaan kepada sahabat, tawakal, dan kalimat hauqalah.',
    content: '',
    items: [
      {
        label: 'Shalawat Putaran 1 — Nurul Huda',
        countBadge: '1 dari 3',
        arabic:
          'اَللّٰهُمَّ صَلِّ أَفْضَلَ الصَّلَاةِ عَلَى أَسْعَدِ مَخْلُوقَاتِكَ نُورِ الْهُدَى سَيِّدِنَا وَمَوْلَانَا مُحَمَّدٍ وَعَلَى آلِ سَيِّدِنَا مُحَمَّدٍ، عَدَدَ مَعْلُومَاتِكَ وَمِدَادَ كَلِمَاتِكَ كُلَّمَا ذَكَرَكَ الذَّاكِرُونَ وَغَفَلَ عَنْ ذِكْرِكَ الْغَافِلُونَ.',
        latin:
          "Allaahumma shalli afdhalash-shalaati 'alaa as'adi makhluuqaatika nuuril-hudaa sayyidinaa wa maulaanaa Muhammadin wa 'alaa aali sayyidinaa Muhammad, 'adada ma'luumaatika wa midaada kalimaatika kullamaa dzakarakadz-dzaakiruuna wa ghafala 'an dzikrikal-ghaafiluun.",
        translation:
          'Ya Allah, limpahkanlah shalawat yang paling utama kepada makhluk-Mu yang paling bahagia, cahaya petunjuk, junjungan kami Nabi Muhammad dan kepada keluarga beliau, sebanyak bilangan ilmu-Mu dan tinta kalimat-kalimat-Mu, setiap kali orang-orang yang berzikir mengingat-Mu dan orang-orang yang lalai melupakan-Mu.'
      },
      {
        label: 'Shalawat Putaran 2 — Syamsidh Dhuha',
        countBadge: '2 dari 3',
        arabic:
          'اَللّٰهُمَّ صَلِّ أَفْضَلَ الصَّلَاةِ عَلَى أَسْعَدِ مَخْلُوقَاتِكَ شَمْسِ الضُّحَى سَيِّدِنَا وَمَوْلَانَا مُحَمَّدٍ وَعَلَى آلِ سَيِّدِنَا مُحَمَّدٍ، عَدَدَ مَعْلُومَاتِكَ وَمِدَادَ كَلِمَاتِكَ كُلَّمَا ذَكَرَكَ الذَّاكِرُونَ وَغَفَلَ عَنْ ذِكْرِكَ الْغَافِلُونَ.',
        latin:
          "Allaahumma shalli afdhalash-shalaati 'alaa as'adi makhluuqaatika syamsidh-dhuhaa sayyidinaa wa maulaanaa Muhammadin wa 'alaa aali sayyidinaa Muhammad, 'adada ma'luumaatika wa midaada kalimaatika kullamaa dzakarakadz-dzaakiruuna wa ghafala 'an dzikrikal-ghaafiluun.",
        translation:
          'Ya Allah, limpahkanlah shalawat yang paling utama kepada makhluk-Mu yang paling bahagia, matahari waktu dhuha, junjungan kami Nabi Muhammad dan kepada keluarga beliau, sebanyak bilangan ilmu-Mu dan tinta kalimat-kalimat-Mu, setiap kali orang-orang yang berzikir mengingat-Mu dan orang-orang yang lalai melupakan-Mu.'
      },
      {
        label: 'Shalawat Putaran 3 — Badrid Duja',
        countBadge: '3 dari 3',
        arabic:
          'اَللّٰهُمَّ صَلِّ أَفْضَلَ الصَّلَاةِ عَلَى أَسْعَدِ مَخْلُوقَاتِكَ بَدْرِ الدُّجَى سَيِّدِنَا وَمَوْلَانَا مُحَمَّدٍ وَعَلَى آلِ سَيِّدِنَا مُحَمَّدٍ، عَدَدَ مَعْلُومَاتِكَ وَمِدَادَ كَلِمَاتِكَ كُلَّمَا ذَكَرَكَ الذَّاكِرُونَ وَغَفَلَ عَنْ ذِكْرِكَ الْغَافِلُونَ.',
        latin:
          "Allaahumma shalli afdhalash-shalaati 'alaa as'adi makhluuqaatika badrid-dujaa sayyidinaa wa maulaanaa Muhammadin wa 'alaa aali sayyidinaa Muhammad, 'adada ma'luumaatika wa midaada kalimaatika kullamaa dzakarakadz-dzaakiruuna wa ghafala 'an dzikrikal-ghaafiluun.",
        translation:
          'Ya Allah, limpahkanlah shalawat yang paling utama kepada makhluk-Mu yang paling bahagia, bulan purnama di kegelapan malam, junjungan kami Nabi Muhammad dan kepada keluarga beliau, sebanyak bilangan ilmu-Mu dan tinta kalimat-kalimat-Mu, setiap kali orang-orang yang berzikir mengingat-Mu dan orang-orang yang lalai melupakan-Mu.'
      },
      {
        label: 'Salam, Ridha Sahabat, Hasbalah & Hauqalah',
        arabic:
          'وَسَلِّمْ وَرَضِيَ اللّٰهُ تَعَالَى عَنْ سَادَاتِنَا أَصْحَابِ رَسُولِ اللّٰهِ أَجْمَعِينَ.\nحَسْبُنَا اللّٰهُ وَنِعْمَ الْوَكِيلُ، نِعْمَ الْمَوْلَى وَنِعْمَ النَّصِيرُ.\nوَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللّٰهِ الْعَلِيِّ الْعَظِيمِ.',
        latin:
          "Wa sallim wa radhiyallaahu ta'aalaa 'an saadaatinaa ash-haabi rasuulillaahi ajma'iin. Hasbunallaahu wa ni'mal-wakiil, ni'mal-maulaa wa ni'man-nashiir. Wa laa haula wa laa quwwata illaa billaahil-'aliyyil-'azhiim.",
        translation:
          'Dan limpahkanlah salam serta semoga Allah Ta\'ala meridhai para junjungan kami seluruh sahabat Rasulullah. Cukuplah Allah menjadi penolong kami, dan Dia sebaik-baik pelindung, sebaik-baik pemimpin, dan sebaik-baik penolong. Tiada daya dan upaya melainkan dengan pertolongan Allah Yang Maha Tinggi lagi Maha Agung.'
      }
    ]
  },
  {
    title: '10. Istighfar (3x) & Pengantar Dzikir Tahlil',
    subtitle: 'Memohon ampunan Allah SWT sebelum masuk ke dzikir inti Tahlil.',
    content: '',
    items: [
      {
        label: 'Istighfar',
        countBadge: 'Dibaca 3x',
        countTarget: 3,
        arabic: 'أَسْتَغْفِرُ اللّٰهَ الْعَظِيمَ',
        latin: "Astaghfirullaahal-'azhiim.",
        translation: 'Aku memohon ampunan kepada Allah Yang Maha Agung.',
        note: 'Dalam versi lengkap dapat ditambah: "Alladzii laa ilaaha illaa huwal-hayyul-qayyuumu wa atuubu ilaih."'
      },
      {
        label: 'Pengantar Dzikir (Afdhaludz Dzikri)',
        arabic: 'أَفْضَلُ الذِّكْرِ فَاعْلَمْ أَنَّهُ:',
        latin: "Afdhaludz-dzikri fa'lam annahuu:",
        translation: 'Dzikir yang paling utama, ketahuilah sesungguhnya adalah:',
        note: 'Dibaca oleh imam sebagai pembuka kalimat tauhid berjamaah.'
      },
      {
        label: 'Kalimat Tauhid Pembuka (3 Sifat Kemuliaan)',
        arabic:
          'لَا إِلٰهَ إِلَّا اللّٰهُ، حَيٌّ مَوْجُودٌ\nلَا إِلٰهَ إِلَّا اللّٰهُ، حَيٌّ مَعْبُودٌ\nلَا إِلٰهَ إِلَّا اللّٰهُ، حَيٌّ بَاقٍ',
        latin:
          "Laa ilaaha illallaah, hayyun maujuud.\nLaa ilaaha illallaah, hayyun ma'buud.\nLaa ilaaha illallaah, hayyun baaq.",
        translation:
          'Tiada Tuhan selain Allah, Dzat Yang Maha Hidup lagi Ada.\nTiada Tuhan selain Allah, Dzat Yang Maha Hidup lagi Disembah.\nTiada Tuhan selain Allah, Dzat Yang Maha Hidup lagi Kekal Abadi.'
      }
    ]
  },
  {
    title: '11. Dzikir Inti Tahlil (Laa Ilaaha Illallah)',
    subtitle: 'Inti amaliah Tahlilan yang dibaca berjamaah dengan khusyuk (33x atau 100x).',
    content: '',
    items: [
      {
        label: 'Kalimat Tahlil Utama',
        countBadge: '33x / 100x',
        countTarget: 33,
        arabic: 'لَا إِلٰهَ إِلَّا اللّٰهُ',
        latin: 'Laa ilaaha illallaah.',
        translation: 'Tiada Tuhan selain Allah.',
        note: 'Lazim dibaca 33x (ringkas) atau 100x (lengkap) dipimpin oleh imam tahlil dengan irama berjamaah.'
      },
      {
        label: 'Penutup Kalimat Tauhid (Kalimah Thayyibah)',
        countBadge: '1x',
        arabic:
          'لَا إِلٰهَ إِلَّا اللّٰهُ مُحَمَّدٌ رَسُولُ اللّٰهِ صَلَّى اللّٰهُ عَلَيْهِ وَسَلَّمَ، كَلِمَةُ حَقٍّ عَلَيْهَا نَحْيَا وَعَلَيْهَا نَمُوتُ وَبِهَا نُبْعَثُ إِنْ شَاءَ اللّٰهُ مِنَ الْآمِنِينَ.',
        latin:
          "Laa ilaaha illallaahu Muhammadur-rasuulullaahi shallallaahu 'alaihi wa sallam, kalimatu haqqin 'alaihaa nahyaa wa 'alaihaa namuutu wa bihaa nub'atsu in syaa-allaahu minal-aaminiin.",
        translation:
          'Tiada Tuhan selain Allah, Nabi Muhammad adalah utusan Allah SAW. Itulah kalimat kebenaran; dengan kalimat itu kami hidup, dengan kalimat itu kami wafat, dan dengan kalimat itu pula insya Allah kami dibangkitkan termasuk golongan orang-orang yang aman (dari siksa).'
      }
    ]
  },
  {
    title: '12. Shalawat, Tasbih & Pengantar Al-Fatihah Penutup',
    subtitle: 'Rangkaian shalawat dan tasbih sebelum menutup dengan Al-Fatihah serta Doa Tahlil.',
    content: '',
    items: [
      {
        label: 'Shalawat Nabi (2x + 1x)',
        countBadge: '3x',
        countTarget: 3,
        arabic:
          'اَللّٰهُمَّ صَلِّ عَلَى مُحَمَّدٍ، اَللّٰهُمَّ صَلِّ عَلَيْهِ وَسَلِّمْ (×٢)\nاَللّٰهُمَّ صَلِّ عَلَى مُحَمَّدٍ، يَا رَبِّ صَلِّ عَلَيْهِ وَسَلِّمْ (×١)',
        latin:
          "Allaahumma shalli 'alaa Muhammad, Allaahumma shalli 'alaihi wa sallim (2x).\nAllaahumma shalli 'alaa Muhammad, yaa rabbi shalli 'alaihi wa sallim (1x).",
        translation:
          'Ya Allah, limpahkanlah rahmat kepada Nabi Muhammad. Ya Allah, limpahkanlah rahmat dan keselamatan kepada beliau (2x).\nYa Allah, limpahkanlah rahmat kepada Nabi Muhammad. Wahai Tuhanku, limpahkanlah rahmat dan keselamatan kepada beliau (1x).'
      },
      {
        label: 'Tasbih & Tahmid (Subhanallah wa Bihamdih)',
        countBadge: 'Dibaca 33x',
        countTarget: 33,
        arabic: 'سُبْحَانَ اللّٰهِ وَبِحَمْدِهِ، سُبْحَانَ اللّٰهِ الْعَظِيمِ',
        latin: "Subhaanallaahi wa bihamdihii, subhaanallaahil-'azhiim.",
        translation: 'Maha Suci Allah dengan segala puji bagi-Nya, Maha Suci Allah Yang Maha Agung.',
        note: 'Dalam majelis tahlil NU umumnya dibaca 33x atau 7x secara berjamaah.'
      },
      {
        label: 'Shalawat Penutup Dzikir',
        countBadge: '3x',
        countTarget: 3,
        arabic:
          'اَللّٰهُمَّ صَلِّ عَلَى حَبِيبِكَ سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِهِ وَصَحْبِهِ وَسَلِّمْ (×٢)\nاَللّٰهُمَّ صَلِّ عَلَى حَبِيبِكَ سَيِّدِنَا مُحَمَّدٍ وَعَلَى آلِهِ وَصَحْبِهِ وَبَارِكْ وَسَلِّمْ أَجْمَعِينَ (×١)',
        latin:
          "Allaahumma shalli 'alaa habiibika sayyidinaa Muhammadin wa 'alaa aalihii wa shahbihii wa sallim (2x).\nAllaahumma shalli 'alaa habiibika sayyidinaa Muhammadin wa 'alaa aalihii wa shahbihii wa baarik wa sallim ajma'iin (1x).",
        translation:
          'Ya Allah, limpahkanlah rahmat dan keselamatan kepada kekasih-Mu, junjungan kami Nabi Muhammad, beserta keluarga dan para sahabat beliau (2x).\nYa Allah, limpahkanlah rahmat, keberkahan, dan keselamatan kepada kekasih-Mu Nabi Muhammad beserta seluruh keluarga dan sahabat beliau (1x).'
      },
      {
        label: 'Al-Fatihah Sebelum Doa Tahlil',
        countBadge: '1x',
        arabic: 'اَلْفَاتِحَةُ...',
        latin: 'Al-Faatihah...',
        translation: '(Membaca Surat Al-Fatihah 1 kali sebagai pengantar menuju Doa Tahlil).',
        note: 'Jamaah membaca Surat Al-Fatihah secara khusyuk, lalu mengangkat tangan untuk Doa Tahlil.'
      }
    ]
  },
  {
    title: '13. Doa Tahlil — Bagian 1 (Hamdalah & Hadiah Pahala)',
    subtitle: 'Pembukaan doa tahlil dan penyampaian pahala bacaan kepada Nabi Muhammad SAW, para ulama, dan ahli kubur.',
    content: '',
    items: [
      {
        label: 'Ta\'awudz, Basmalah & Hamdalah',
        arabic:
          'أَعُوذُ بِاللّٰهِ مِنَ الشَّيْطَانِ الرَّجِيمِ، بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيمِ.\nاَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ، حَمْدَ الشَّاكِرِينَ حَمْدَ النَّاعِمِينَ، حَمْدًا يُوَافِي نِعَمَهُ وَيُكَافِئُ مَزِيدَهُ، يَا رَبَّنَا لَكَ الْحَمْدُ كَمَا يَنْبَغِي لِجَلَالِ وَجْهِكَ الْكَرِيمِ وَعَظِيمِ سُلْطَانِكَ.',
        latin:
          "A'uudzu billaahi minasy-syaithaanir-rajiim, bismillaahir-rahmaanir-rahiim. Al-hamdu lillaahi rabbil-'aalamiin, hamdasy-syaakiriin hamdan-naa'imiin, hamday yuwaafii ni'amahu wa yukaafi-u maziidah, yaa rabbanaa lakal-hamdu kamaa yanbaghii lijalaali wajhikal-kariim wa 'azhiimi sulthaanik.",
        translation:
          'Aku berlindung kepada Allah dari godaan setan yang terkutuk. Dengan nama Allah Yang Maha Pengasih lagi Maha Penyayang. Segala puji bagi Allah Tuhan semesta alam, pujian orang-orang yang bersyukur dan pujian orang-orang yang mendapat nikmat, pujian yang menyamai nikmat-Nya dan sepadan dengan tambahan nikmat-Nya. Wahai Tuhan kami, segala puji hanya bagi-Mu sebagaimana layak bagi keagungan Dzat-Mu yang mulia dan kebesaran kekuasaan-Mu.'
      },
      {
        label: 'Shalawat Pembuka Doa',
        arabic:
          'اَللّٰهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ فِي الْأَوَّلِينَ، وَصَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ فِي الْآخِرِينَ، وَصَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ فِي كُلِّ وَقْتٍ وَحِينٍ، وَصَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ فِي الْمَلَإِ الْأَعْلَى إِلَى يَوْمِ الدِّينِ.',
        latin:
          "Allaahumma shalli wa sallim 'alaa sayyidinaa Muhammadin fil-awwaliin, wa shalli wa sallim 'alaa sayyidinaa Muhammadin fil-aakhiriin, wa shalli wa sallim 'alaa sayyidinaa Muhammadin fii kulli waqtin wa hiin, wa shalli wa sallim 'alaa sayyidinaa Muhammadin fil-mala-il-a'laa ilaa yaumid-diin.",
        translation:
          'Ya Allah, limpahkanlah shalawat dan salam kepada junjungan kami Nabi Muhammad di kalangan umat terdahulu; limpahkanlah shalawat dan salam kepada Nabi Muhammad di kalangan umat terkemudian; limpahkanlah shalawat dan salam kepada Nabi Muhammad di setiap waktu dan kesempatan; serta limpahkanlah shalawat dan salam kepada Nabi Muhammad di kalangan malaikat tertinggi hingga hari kiamat.'
      },
      {
        label: 'Doa Penyampai Pahala Bacaan (Hadiah Pahala)',
        arabic:
          'اَللّٰهُمَّ تَقَبَّلْ وَأَوْصِلْ ثَوَابَ مَا قَرَأْنَاهُ مِنَ الْقُرْآنِ الْعَظِيمِ، وَمَا هَلَّلْنَا، وَمَا سَبَّحْنَا، وَمَا اسْتَغْفَرْنَا، وَمَا صَلَّيْنَا عَلَى سَيِّدِنَا مُحَمَّدٍ صَلَّى اللّٰهُ عَلَيْهِ وَسَلَّمَ، هَدِيَّةً وَاصِلَةً، وَرَحْمَةً نَازِلَةً، وَبَرَكَةً شَامِلَةً إِلَى حَضْرَةِ حَبِيبِنَا وَشَفِيعِنَا وَقُرَّةِ أَعْيُنِنَا سَيِّدِنَا وَمَوْلَانَا مُحَمَّدٍ صَلَّى اللّٰهُ عَلَيْهِ وَسَلَّمَ، وَإِلَى جَمِيعِ إِخْوَانِهِ مِنَ الْأَنْبِيَاءِ وَالْمُرْسَلِينَ، وَالْأَوْلِيَاءِ وَالشُّهَدَاءِ وَالصَّالِحِينَ، وَالصَّحَابَةِ وَالتَّابِعِينَ، وَالْعُلَمَاءِ الْعَامِلِينَ، وَالْمُصَنِّفِينَ الْمُخْلِصِينَ، وَجَمِيعِ الْمُجَاهِدِينَ فِي سَبِيلِ اللّٰهِ رَبِّ الْعَالَمِينَ، وَالْمَلَائِكَةِ الْمُقَرَّبِينَ، خُصُوصًا سَيِّدَنَا الشَّيْخَ عَبْدَ الْقَادِرِ الْجَيْلَانِي.',
        latin:
          "Allaahumma taqabbal wa aushil tsawaaba maa qara'naahu minal-qur-aanil-'azhiim, wa maa hallalnaa, wa maa sabbahnaa, wa mastaghfarnaa, wa maa shallainaa 'alaa sayyidinaa Muhammadin shallallaahu 'alaihi wa sallam, hadiyyatan waashilatan wa rahmatan naazilatan wa barakatan syaamilatan ilaa hadhrati habiibinaa wa syafii'inaa wa qurrati a'yuninaa sayyidinaa wa maulaanaa Muhammadin shallallaahu 'alaihi wa sallam, wa ilaa jamii'i ikhwaanihii minal-anbiyaa-i wal-mursaliin, wal-auliyaa-i wasy-syuhadaa-i wash-shaalihiin, wash-shahaabati wat-taabi'iin, wal-'ulamaa-il-'aamiliin, wal-mushannifiinal-mukhlishiin, wa jamii'il-mujaahidiina fii sabiilillaahi rabbil-'aalamiin, wal-malaa-ikatil-muqarrabiin, khushuushan sayyidanas-syaikha 'Abdal-Qaadir al-Jailaanii.",
        translation:
          'Ya Allah, terimalah dan sampaikanlah pahala Al-Qur\'an yang agung yang telah kami baca, tahlil yang kami ucapkan, tasbih yang kami panjatkan, istighfar yang kami mohonkan, dan shalawat yang kami haturkan kepada junjungan kami Nabi Muhammad SAW, sebagai hadiah yang sampai, rahmat yang turun, dan berkah yang merata kepada hadirat kekasih kami, pemberi syafaat kami, dan penyejuk mata kami Nabi Muhammad SAW, serta kepada seluruh saudara beliau para nabi, rasul, auliya, syuhada, shalihin, sahabat, tabi\'in, ulama yang mengamalkan ilmunya, pengarang kitab yang ikhlas, para pejuang di jalan Allah Tuhan semesta alam, para malaikat muqarrabin, dan khususnya Syekh Abdul Qadir Al-Jailani.'
      }
    ]
  },
  {
    title: '14. Doa Tahlil — Bagian 2 (Doa Ahli Kubur & Penutup)',
    subtitle: 'Pengkhususan doa untuk almarhum/almarhumah, kelapangan alam kubur, doa sapu jagat, dan penutup majelis.',
    content: '',
    items: [
      {
        label: 'Pengkhususan Ruh & Doa Ampunan Ahli Kubur',
        arabic:
          'ثُمَّ إِلَى أَرْوَاحِ جَمِيعِ أَهْلِ الْقُبُورِ مِنَ الْمُسْلِمِينَ وَالْمُسْلِمَاتِ، وَالْمُؤْمِنِينَ وَالْمُؤْمِنَاتِ مِنْ مَشَارِقِ الْأَرْضِ إِلَى مَغَارِبِهَا بَرِّهَا وَبَحْرِهَا، خُصُوصًا إِلَى آبَائِنَا وَأُمَّهَاتِنَا وَأَجْدَادِنَا وَجَدَّاتِنَا، وَنَخُصُّ خُصُوصًا إِلَى رُوحِ مَنِ اجْتَمَعْنَا هَهُنَا بِسَبَبِهِ وَتَلَوْنَا لِأَجْلِهِ...\nاَللّٰهُمَّ اغْفِرْ لَهُمْ وَارْحَمْهُمْ وَعَافِهِمْ وَاعْفُ عَنْهُمْ.',
        latin:
          "Tsumma ilaa arwaahi jamii'i ahlil-qubuuri minal-muslimiina wal-muslimaat, wal-mu'miniina wal-mu'minaat, min masyaariqil-ardhi ilaa maghaaribihaa barrihaa wa bahrihaa, khushuushan ilaa aabaa-inaa wa ummahaatinaa wa ajdaadinaa wa jaddaatinaa, wa nakhush-shu khushuushan ilaa ruuhi manijtama'naa haahunaa bisababihii wa talaunaa li-ajlihii... Allaahummaghfir lahum warhamhum wa 'aafihim wa'fu 'anhum.",
        translation:
          'Kemudian kepada arwah seluruh ahli kubur dari kalangan muslimin dan muslimat, mukminin dan mukminat, dari timur ke barat bumi baik darat maupun laut; khususnya bapak-bapak kami, ibu-ibu kami, kakek-nenek kami, dan secara khusus lagi kepada ruh almarhum/almarhumah yang menjadi sebab kami berkumpul dan membaca bacaan ini... Ya Allah, ampunilah mereka, rahmatilah mereka, sejahterakanlah mereka, dan maafkanlah segala kesalahan mereka.',
        note: 'Jika almarhum laki-laki tunggal dapat dibaca "-hu" (lahu, warhamhu, wa \'aafihi, wa\'fu \'anhu), jika perempuan "-haa", dan jika jamak "-hum".'
      },
      {
        label: 'Doa Taman Surga & Kelapangan Alam Kubur',
        arabic:
          'اَللّٰهُمَّ أَنْزِلِ الرَّحْمَةَ وَالْمَغْفِرَةَ عَلَى أَهْلِ الْقُبُورِ مِنْ أَهْلِ لَا إِلٰهَ إِلَّا اللّٰهُ مُحَمَّدٌ رَسُولُ اللّٰهِ.\nاَللّٰهُمَّ اجْعَلْ قُبُورَهُمْ رَوْضَةً مِنْ رِيَاضِ الْجِنَانِ، وَلَا تَجْعَلْ قُبُورَهُمْ حُفْرَةً مِنْ حُفَرِ النِّيرَانِ.\nاَللّٰهُمَّ انْقُلْهُمْ مِنْ ضِيقِ اللُّحُودِ وَالْقُبُورِ إِلَى سَعَةِ الدُّورِ وَالْقُصُورِ، فِي سِدْرٍ مَخْضُودٍ وَطَلْحٍ مَنْضُودٍ وَظِلٍّ مَمْدُودٍ وَمَاءٍ مَسْكُوبٍ.',
        latin:
          "Allaahumma anzilir-rahmata wal-maghfirata 'alaa ahlil-qubuuri min ahli laa ilaaha illallaahu Muhammadur-rasuulullaah.\nAllaahummaj'al qubuurahum raudhatan min riyaadhil-jinaan, wa laa taj'al qubuurahum hufratan min hufarin-niiraan.\nAllaahummanqulhum min dhiqil-luhuudi wal-qubuuri ilaa sa'atid-duuri wal-qushuur, fii sidrim makhdhuudin wa thalhim mandhuudin wa zhillim mamduudin wa maa-im maskuub.",
        translation:
          'Ya Allah, turunkanlah rahmat dan ampunan kepada para ahli kubur yang mengucapkan Laa ilaaha illallaah Muhammadur-rasulullah.\nYa Allah, jadikanlah kubur mereka sebagai taman di antara taman-taman surga, dan janganlah Engkau jadikan kubur mereka sebagai jurang di antara jurang-jurang neraka.\nYa Allah, pindahkanlah mereka dari kesempitan liang lahat dan alam kubur menuju keluasan tempat tinggal dan istana surga, di bawah pohon bidara yang tidak berduri, pohon pisang yang bersusun buahnya, naungan yang terbentang luas, dan air yang tercurah.'
      },
      {
        label: 'Doa Keselamatan Dunia Akhirat & Penutup Doa',
        arabic:
          'رَبَّنَا تَقَبَّلْ مِنَّا إِنَّكَ أَنْتَ السَّمِيعُ الْعَلِيمُ، وَتُبْ عَلَيْنَا إِنَّكَ أَنْتَ التَّوَّابُ الرَّحِيمُ.\nرَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ.\nسُبْحَانَ رَبِّكَ رَبِّ الْعِزَّةِ عَمَّا يَصِفُونَ، وَسَلَامٌ عَلَى الْمُرْسَلِينَ، وَالْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ.\nاَلْفَاتِحَةُ...',
        latin:
          "Rabbanaa taqabbal minnaa innaka antas-samii'ul-'aliim, wa tub 'alainaa innaka antat-tawwaabur-rahiim.\nRabbanaa aatinaa fid-dun-yaa hasanatan wa fil-aakhirati hasanatan wa qinaa 'adzaaban-naar.\nSubhaana rabbika rabbil-'izzati 'ammaa yashifuun, wa salaamun 'alal-mursaliin, wal-hamdu lillaahi rabbil-'aalamiin.\nAl-Faatihah...",
        translation:
          'Ya Tuhan kami, terimalah amal ibadah kami, sesungguhnya Engkau Maha Mendengar lagi Maha Mengetahui; dan terimalah taubat kami, sesungguhnya Engkau Maha Penerima taubat lagi Maha Penyayang.\nYa Tuhan kami, berilah kami kebaikan di dunia dan kebaikan di akhirat, serta peliharalah kami dari siksa api neraka.\nMaha Suci Tuhanmu, Tuhan Yang Maha Perkasa dari apa yang mereka sifatkan. Dan kesejahteraan dilimpahkan atas para rasul. Segala puji bagi Allah Tuhan semesta alam.\n(Ditutup bersama dengan membaca Surat Al-Fatihah 1 kali).'
      }
    ]
  }
];

export const TAHLIL_PAGES = TAHLILAN_PAGES;
