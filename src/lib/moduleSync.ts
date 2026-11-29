export const syncModules = async () => {
  return true;
};

export const stopModuleSync = (clear: boolean = false) => {
  return clear;
};

export default { syncModules, stopModuleSync };
