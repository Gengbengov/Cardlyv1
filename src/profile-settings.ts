export const avatars = {
  fox: 'Лиса', cat: 'Кот', panda: 'Панда', owl: 'Сова', bear: 'Медведь', rabbit: 'Кролик',
};

export type Avatar = keyof typeof avatars;
export const dailyGoals = [5, 10, 20, 30, 50];
export type ProfileSettings = { avatar: Avatar; dailyGoal: number; registeredAt: number | null };
export type Learner = ProfileSettings & { name: string };
export type ProfileChange = Partial<Pick<Learner, 'avatar' | 'name' | 'dailyGoal'>>;

export function avatarSrc(avatar: Avatar) {
  return '/avatars/' + avatar + '.svg';
}
