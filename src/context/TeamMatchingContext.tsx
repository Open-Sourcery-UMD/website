'use client';

import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext'; // import your AuthContext hook

interface TeamMatchingData {
  year: string | null;
  technologies: string[];
  topics: string[];
}

const TeamMatchingContext = createContext<{
  data: TeamMatchingData;
  setData: React.Dispatch<React.SetStateAction<TeamMatchingData>>;
} | null>(null);

export const TeamMatchingProvider = ({ children }: { children: ReactNode }) => {
  const { firestoreUser } = useAuth(); // get Firestore user from AuthContext
  const [data, setData] = useState<TeamMatchingData>({
    year: null,
    technologies: [],
    topics: [],
  });

  useEffect(() => {
    if (firestoreUser) {
      setData({
        year: firestoreUser.graduationYear || null,
        technologies: firestoreUser.technologiesExperiencedWith || [],
        topics: firestoreUser.preferredTopics || [],
      });
    } else {
      setData({ year: null, technologies: [], topics: [] });
    }
  }, [firestoreUser]);

  return (
    <TeamMatchingContext.Provider value={{ data, setData }}>
      {children}
    </TeamMatchingContext.Provider>
  );
};

export const useTeamMatching = () => {
  const ctx = useContext(TeamMatchingContext);
  if (!ctx) throw new Error('useTeamMatching must be used within a TeamMatchingProvider');
  return ctx;
};
