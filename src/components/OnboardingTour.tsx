import React, { useState, useEffect } from 'react';
import { EVENTS, Joyride, STATUS, type EventData, type Step } from 'react-joyride';

const OnboardingTour: React.FC = () => {
  const [run, setRun] = useState(false);

  useEffect(() => {
    try {
      const hasSeenTour = localStorage.getItem('hasSeenTour');
      if (hasSeenTour) return;

      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
        const timer = window.setTimeout(() => {
          const targetEl = document.querySelector('#tour-logo');
          if (targetEl && targetEl.getBoundingClientRect().width > 0) {
            setRun(true);
          }
        }, 400);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const steps: Step[] = [
    {
      target: '#tour-logo',
      content: 'Selamat datang di Caruban Core, pusat layanan PC IPNU & IPPNU Kab. Cirebon.',
    },
    {
      target: '#tour-nav-maps',
      content: 'Lihat sebaran PAC, PR & PK per zona di menu Peta.',
    },
    {
      target: '#tour-notifications',
      content: 'Pantau notifikasi agenda dan surat masuk di sini.',
    },
    {
      target: '#tour-profile',
      content: 'Atur profil dan akun Anda kapan saja.',
    },
  ];

  const handleJoyrideEvent = (data: EventData) => {
    if (
      data.status === STATUS.FINISHED ||
      data.status === STATUS.SKIPPED ||
      data.type === EVENTS.TARGET_NOT_FOUND ||
      data.type === EVENTS.ERROR
    ) {
      try {
        localStorage.setItem('hasSeenTour', 'true');
      } catch {
        // ignore storage errors
      }
      setRun(false);
    }
  };

  return (
    <Joyride
      steps={steps}
      run={run}
      continuous
      onEvent={handleJoyrideEvent}
      options={{
        buttons: ['back', 'primary', 'skip'],
        skipBeacon: true,
        primaryColor: '#059669',
      }}
      locale={{
        back: 'Kembali',
        next: 'Lanjut',
        last: 'Selesai',
        skip: 'Lewati',
        close: 'Tutup',
      }}
    />
  );
};

export default OnboardingTour;
