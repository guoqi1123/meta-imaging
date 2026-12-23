window.HELP_IMPROVE_VIDEOJS = false;

$(document).ready(function () {
  const carousels = bulmaCarousel.attach('.carousel', {
    slidesToScroll: 1,
    slidesToShow: 1,
    breakpoints: [], // Each slide already contains one complete comparison grid.
    loop: true,
    infinite: true,
    autoplay: true,
    autoplaySpeed: 5000
  });

  // Bulma only remeasures on breakpoint changes. Reflow on rotation as well.
  if ('ResizeObserver' in window) {
    carousels.forEach(function (carousel) {
      const resize = new ResizeObserver(function () {
        if (carousel.wrapper.clientWidth === carousel.slideWidth) return;
        carousel._setDimensions();
        carousel.transitioner.apply(true);
      });
      resize.observe(carousel.wrapper);
    });
  }

  bulmaSlider.attach();
});
