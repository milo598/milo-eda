var edaEsbuildExportName = (() => {
  async function openMilo() {
    await eda.sys_IFrame.openIFrame('/iframe/index.html', 540, 680, 'milo-eda-main', {
      title: 'Milo EDA', minimizeButton: true, maximizeButton: true, grayscaleMask: false,
    });
  }
  return Object.defineProperty({ openMilo }, '__esModule', { value: true });
})();
