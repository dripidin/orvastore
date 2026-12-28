import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();

export const APP_CONFIG = {
  name: "ORVA Store",
  version: packageJson.version,
  copyright: `© ${currentYear}, ORVA Store.`,
  meta: {
    title: "ORVA Store — لوحة الإدارة",
    description: "لوحة إدارة متجر ORVA للطلبيات والدفع عند الاستلام",
  },
};
