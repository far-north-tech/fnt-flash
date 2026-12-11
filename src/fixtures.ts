// DfuSe "Internal Flash" interface strings of ST ROM bootloaders, as reported by `dfu-util -l`.
export const DESCRIPTORS = {
  stm32f072: "@Internal Flash  /0x08000000/064*0002Kg",
  stm32l432: "@Internal Flash  /0x08000000/0128*0002Kg",
  stm32f405: "@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg",
};
